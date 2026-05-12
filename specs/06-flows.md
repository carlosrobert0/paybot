# 06 — Fluxos

Os 4 fluxos completos do PayBot, do clique do usuário até o estado final no DB e onchain.

## 1. Bootstrap (uma vez por DAO)

Antes do uso normal, alguém roda [scripts/bootstrap-dao.ts](../scripts/bootstrap-dao.ts) com a pubkey do multisig. O script:

1. Conecta via `loadSolanaConfig()`
2. Lê `multisig` onchain via `SquadsClient.getMultisig(multisigPda)`
3. Insere row em `daos`: `{name, multisig_pda, vault_pda, threshold}`
4. Pra cada `member` onchain, insere row em `members`: `{dao_id, pubkey}`
5. Imprime IDs gerados

Pré-requisitos:
- Multisig existente em https://devnet.v4.squads.so/
- Fee-payer já adicionado como member com permissões Proposer-only + Executor-only
- Vault precisa ter USDC devnet pra demos (mint via faucet, send pro vault PDA)

## 2. Linking (`/link`)

Liga um Telegram user → uma wallet via assinatura criptográfica.

### Sequence

```
User (TG)         Bot              Server         User (Phantom)
   │               │                 │                  │
   │   /link       │                 │                  │
   ├──────────────►│                 │                  │
   │               │ startLink()     │                  │
   │               ├────────────────►│                  │
   │               │                 │ create pending_  │
   │               │                 │ action(type=link)│
   │               │   {nonce, url}  │                  │
   │               │◄────────────────┤                  │
   │ "Abrir página"│                 │                  │
   │◄──────────────┤                 │                  │
   │                                 │                  │
   │ click link → /link/:actionId    │                  │
   ├────────────────────────────────►│                  │
   │                                 │  HTML page       │
   │◄────────────────────────────────┤                  │
   │ click "Conectar Phantom"        │                  │
   ├────────────────────────────────────────────────────►│
   │                                 │  signMessage(nonce)
   │◄───────────────────────────────────────────────────┤
   │ POST /api/link/:actionId/confirm                   │
   │  {pubkey, signature, nonce}     │                  │
   ├────────────────────────────────►│                  │
   │                  confirmLink()  │                  │
   │                                 ├──┐               │
   │                                 │  │ verify sig    │
   │                                 │  │ find member   │
   │                                 │  │ create        │
   │                                 │  │ channel_link  │
   │                                 │◄─┘               │
   │           "✅ Linkado!"         │                  │
   │◄────────────────────────────────┤                  │
```

### Detalhes

**Nonce format**: `PayBot-link-<random>-<timestamp>` (gerado em [packages/core/src/signature.ts](../packages/core/src/signature.ts)). TTL de 15 min via `isNonceFresh()`.

**Verificação de assinatura**: `nacl.sign.detached.verify(messageBytes, signatureBytes, pubkeyBytes)` — Ed25519. Mensagem assinada = o nonce em UTF-8 puro.

**Pubkey precisa ser member**: o `LinkService.confirmLink` faz `db.from("members").select().eq("pubkey", opts.pubkey)`. Se não existe ⇒ erro `Pubkey ... não é membro de nenhuma DAO no PayBot`.

**Resultado**: row em `channel_links`. Audit log: `channel.linked`.

## 3. Propose payment (`/pay`)

### Sequence

```
User (TG)        Bot              core            Solana RPC
   │              │                 │                  │
   │ /pay 500 USDC para @joao                          │
   ├─────────────►│                 │                  │
   │              │ parseCommand    │                  │
   │              ├──┐              │                  │
   │              │  │ → Intent:pay │                  │
   │              │◄─┘              │                  │
   │              │ propose(intent, ctx)               │
   │              ├────────────────►│                  │
   │              │                 │ findByExternalId │
   │              │                 ├──┐               │
   │              │                 │  │ channel_link  │
   │              │                 │  │ → member      │
   │              │                 │◄─┘               │
   │              │                 │ contactRepo      │
   │              │                 │ findByNickname   │
   │              │                 ├──┐               │
   │              │                 │  │ → destPubkey  │
   │              │                 │◄─┘               │
   │              │                 │ getMultisig      │
   │              │                 ├─────────────────►│
   │              │                 │ {threshold,idx}  │
   │              │                 │◄─────────────────┤
   │              │                 │ buildUsdcXferIx  │
   │              │                 │ proposePayment   │
   │              │                 ├─────────────────►│
   │              │                 │  vaultTxCreate   │
   │              │                 │  proposalCreate  │
   │              │                 │ {tx,proposal,sig}│
   │              │                 │◄─────────────────┤
   │              │                 │ paymentRepo.create
   │              │                 │ auditRepo.log     │
   │              │                 │ notifySigners    │
   │              │                 ├──┐               │
   │              │                 │  │ for each member-channel│
   │              │                 │  │  pendingAction.create  │
   │              │                 │  │  adapter.sendMessage   │
   │              │                 │  │  paymentMsg.create     │
   │              │                 │◄─┘                        │
   │     "✅ Proposta criada!"      │                            │
   │◄─────────────┤◄────────────────┤
```

### Detalhes

Implementação: [packages/core/src/payment-service.ts](../packages/core/src/payment-service.ts) → `PaymentService.propose()`.

**Validações** (em ordem, retornam `{ok: false, error}` se falham):
1. Existe `channel_link` pro `(channel, externalUserId)` — senão `Você ainda não vinculou sua wallet. Use /link primeiro.`
2. DAO existe (consistência interna)
3. Se destination é nickname, contato existe — senão `Contato @X não encontrado. Use /addcontact ...`
4. Token = USDC — outros são rejeitados

**`transactionIndex` race condition**: lemos `multisig.transactionIndex` e somamos 1. Se duas pessoas propõem simultaneamente, uma vai falhar com erro do Squads. Mitigação futura: retry com novo index.

**Notificação**: pra cada member da DAO **incluindo o proposer**, lookup de `channel_links`, e pra cada link cria `pending_action` (approve + reject) e envia mensagem com botões. Em Squads, propor não conta como aprovar — o proposer ainda precisa votar separadamente. Members sem permissão Voter (ex: o fee-payer do bot) não aparecem porque não têm `channel_link`.

**Mensagem formatada** ([formatProposalMessage](../packages/core/src/payment-service.ts)):
```
💸 *Nova proposta de pagamento*

*500 USDC* → @joao
Proposto por: Maria
📝 _consulting april_

_DAO: Acme DAO_
```
Com botões `[✅ Aprovar][❌ Rejeitar]`. Cada `payload` é `approve:<actionId>` / `reject:<actionId>`.

## 4. Approve & execute

Disparado quando um co-signatário clica em **✅ Aprovar**.

### Sequence

```
User (TG)        Bot      core/Approval        Server      User (Phantom)
   │              │            │                  │              │
   │ click [Aprovar]           │                  │              │
   ├─────────────►│            │                  │              │
   │       onButton(cb)        │                  │              │
   │              ├───────────►│                  │              │
   │              │ handleButton(cb)              │              │
   │              │            │ verify ownership │              │
   │              │            │ buildApproveTx   │              │
   │              │            │ setSerializedTx  │              │
   │              │            │ buildSolanaPayLink              │
   │  "Abrir Phantom"          │                  │              │
   │◄─────────────┤◄───────────┤                  │              │
   │                                              │              │
   │ click "Assinar com Phantom"                  │              │
   ├──────────────────────────────────────────────────────────►  │
   │                                              │              │
   │              GET /api/sign/approve/:actionId│              │
   │              ◄─────────────────────────────────────────────┤
   │              {label, icon}  ───────────────────────────────►│
   │                                              │              │
   │              POST /api/sign/approve/:actionId│              │
   │              ◄─────────────────────────────────────────────┤
   │              getSerializedTxForSigning(actionId)            │
   │              {transaction: <base64>}  ─────────────────────►│
   │                                              │              │
   │                                              │   tx.sign()  │
   │                                              │   broadcast  │
   │                                              ├──────────────►Solana
   │                                              │              │
   │              POST /broadcast {sig}           │              │
   │              ◄─────────────────────────────────────────────┤
   │              onSignatureReceived(actionId, sig)             │
   │                            │ markConsumed    │              │
   │                            │ getProposal     │              │
   │                            ├─────────────────────────────►RPC
   │                            │ {status: Approved}             │
   │                            │◄─────────────────────────────┤
   │                            │ updateStatus("approved")        │
   │                            │ tryExecute                      │
   │                            ├─────────────────────────────►RPC
   │                            │  vaultTransactionExecute        │
   │                            │ {sig}                           │
   │                            │◄─────────────────────────────┤
   │                            │ updateStatus("executed",sig)    │
   │                            │ notifyOutcome                   │
   │  edit msg "✅ Pagamento executado! [Ver onchain]"           │
   │◄─────────────┤◄───────────┤
```

### Detalhes

Implementação: [packages/core/src/approval-service.ts](../packages/core/src/approval-service.ts).

#### `handleButton(cb)` — clique no botão Telegram
1. Parse payload: `approve:<actionId>` ou `reject:<actionId>`
2. Lookup `pending_actions` — se expirado/consumido, mensagem "expirou ou já foi usada"
3. **Auth**: verificar que `cb.user.externalId` corresponde a `pending.member_id` (via `channel_links`). Se não, mensagem "Esse botão não é pra você"
4. Buscar `payment` + `dao`
5. Construir tx via `squads.buildApproveTx({multisigPda, transactionIndex, member})` — bot pré-assina como fee payer, falta só sig do member
6. Salvar serialized_tx em `pending_actions.serialized_tx`
7. Gerar deeplink com `buildSolanaPayLink(...)`
8. Responder no chat: "Abra no celular pra aprovar: [Assinar com Phantom](solana:...)"
9. Audit: `payment.approve.requested`

#### `getSerializedTxForSigning(actionId)` — Phantom faz POST
Lookup, valida não-expirado e não-consumido, retorna `serialized_tx`.

#### `onSignatureReceived(actionId, signature)` — após broadcast
1. Marca `pending_action.consumed_at = now()`, `signature = ...`
2. Lê estado do proposal onchain via `squads.getProposal(...)`
3. Se status `Approved` → `paymentRepo.updateStatus("approved")` → `tryExecute(paymentId)`
4. Se status `Rejected` → `paymentRepo.updateStatus("rejected")` → `notifyOutcome("rejected")`
5. Se status `Cancelled` → `paymentRepo.updateStatus("cancelled")`

(Se threshold ainda não atingido, status fica `Active` e nada acontece além do consume da action — outros membros ainda precisam aprovar.)

#### `tryExecute(paymentId)`
1. Recarrega payment com dao join, valida `status === "approved"`
2. `squads.executeProposal({multisigPda, transactionIndex})` — bot é Executor, broadcasta a tx
3. Se sucesso: `paymentRepo.updateStatus("executed", {execution_signature})`, `notifyOutcome("executed", sig)`
4. Se falha: `paymentRepo.updateStatus("failed")`, audit `payment.execution_failed`

#### `notifyOutcome(paymentId, outcome, signature?)`
Pra cada `payment_messages` da proposta (= todas as mensagens de notificação que mandamos), faz `adapter.editMessage` substituindo o texto. Se a mensagem foi deletada, ignora silenciosamente (`try/catch`).

Mensagem final:
```
✅ *Pagamento executado!*
🔗 Ver onchain
```
Onde "Ver onchain" = `https://explorer.solana.com/tx/<sig>?cluster=devnet`.

## Reconciliação onchain — polling

Phantom mobile **não chama o endpoint `/broadcast`** após assinar e broadcastar a tx. Isso significa que o servidor não tem como saber que houve aprovação só por callback do wallet. Solução: poller em background.

[apps/bot-telegram/src/index.ts](../apps/bot-telegram/src/index.ts) liga `setInterval(approvalService.pollAll, 5000)`. A cada 5s:

1. Lê todos os `payments` com status em `('pending', 'approved')`
2. Pra cada um, chama `checkAndExecute(paymentId)`:
   - Lê estado efetivo da proposal onchain via `SquadsClient.getProposal()`
   - Squads V4 **não atualiza `proposal.status`** automaticamente quando threshold é atingido — `getProposal` computa o status efetivo de `approved.length >= threshold`
   - Se Approved → `paymentRepo.updateStatus("approved")` → `tryExecute` → `notifyOutcome("executed")`
   - Se Rejected → atualiza + `notifyOutcome("rejected")`
   - Se Active/Draft → no-op

Idempotente: chamar `checkAndExecute` em payment já executado é no-op.

Override do interval via `PAYBOT_POLL_INTERVAL_MS` (default 5000).

## Latências esperadas

Devnet, com polling de 5s:

| Etapa | Latência |
|---|---|
| `/pay` → "Proposta criada" | ~3-5s (2 RPC writes + DB) |
| Click [Aprovar] → "Abrir Phantom" | ~1s (1 RPC read + DB) |
| Phantom assina + broadcast | depende do user (~5-15s) |
| Confirmação onchain | ~1-3s |
| Poller detecta Approved | 0-5s (próximo tick) |
| Auto-execute → confirmation | ~3-5s |
| Edit da mensagem original | ~1s |

**Total /pay → executed visível no chat**: ~25-40s (com 2 aprovações sequenciais). Com Helius webhooks: ~10-15s (roadmap).

## Estados de erro

| Erro | Onde | Comportamento |
|---|---|---|
| Wallet não linkada | propose | Mensagem "use /link" |
| Contato não existe | propose | Mensagem "use /addcontact" |
| RPC down | propose / approve / execute | Mensagem "Falha ao criar proposta onchain: ..." |
| Threshold não atingido após aprovar | onSignatureReceived | DB fica `pending`, sem notificação extra |
| Execute falha (vault sem fundos, etc) | tryExecute | DB vira `failed`, audit log com erro, sem notificação ao user (TODO) |
| Action expirada (>15min) | handleButton | Mensagem "expirou ou já foi usada" |
| Botão clicado por usuário errado | handleButton | Mensagem "esse botão não é pra você" |
