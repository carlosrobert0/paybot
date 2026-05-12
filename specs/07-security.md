# 07 — Segurança

## Garantia central: self-custody

> O PayBot **não pode mover fundos** sem que membros humanos do multisig assinem com suas próprias wallets.

Essa garantia é estrutural — vem do programa Squads onchain, não da nossa boa vontade. Funciona assim:

### 1. Bot é membro com permissões cirúrgicas
O fee-payer keypair do bot está adicionado ao Squads multisig com:
- ✅ **Proposer** (pode criar proposta)
- ✅ **Executor** (pode executar quando threshold é atingido)
- ❌ **NÃO Voter** (não pode aprovar nada)

Ou seja: o bot pode propor o que quiser e executar o que está aprovado, mas precisa que humanos votem. Se um atacante sequestrar a chave do fee-payer, ele pode propor pagamentos pra ele mesmo — mas não consegue aprová-los.

### 2. Aprovações são feitas pelas wallets dos signatários
Quando um co-signatário clica "Aprovar":
- Bot **constrói** a tx `proposalApprove`
- Bot **pré-assina** a parte de fee payer (paga rent)
- Bot **NÃO assina** a parte de member
- Phantom mobile abre, mostra preview, signatário **assina com sua chave privada que nunca sai do Phantom**
- Phantom broadcasta

Mecanismo: [Solana Pay sign-transaction protocol](https://docs.solanapay.com/spec). A chave privada do signatário fica no enclave do device (iOS Secure Enclave, Android Keystore).

### 3. Verdade é onchain
- Status do payment no DB é mirror, não fonte
- Se DB diz `executed` mas onchain diz `Active`, onchain ganha
- Auditor de uma DAO pode reconstruir tudo lendo só o multisig PDA

## Modelo de ameaça

### Atores
- **Bot operator** — quem roda o servidor PayBot. Tem acesso ao fee-payer keypair, DB, env vars.
- **DAO members** — humanos com wallets. Cada um controla sua própria chave.
- **Outsider** — alguém sem credenciais.

### Ameaças e mitigações

| Ameaça | Pode causar dano? | Como evitamos |
|---|---|---|
| Outsider envia `/pay` falso | ❌ Não | `channel_link` exige assinatura prévia; sem link, `/pay` é rejeitado |
| Outsider clica botão "Aprovar" no chat de outro | ❌ Não | `handleButton` verifica `cb.user.externalId` ↔ `pending.member_id` via channel_link |
| Atacante linka Telegram dele à wallet de Maria | ❌ Não | Linking exige assinatura Ed25519 do nonce com a chave privada da Maria |
| Bot operator malicioso propõe pagamento pra ele mesmo | ⚠️ Pode propor | Não pode aprovar — proposta morre se signatários não votam |
| Bot operator manipula DB (status falso) | ⚠️ UI mente | Onchain é a verdade — Squads UI / Solscan revelam o estado real |
| Fee-payer key vazada → atacante propõe spam | ⚠️ DoS na DAO | Mitigação: rotação rápida de fee-payer (tirar o membro velho do multisig); rate limit no roadmap |
| Phantom mobile comprometido | 🔥 Total | Fora do escopo — wallet security é responsabilidade do user |
| RPC malicioso retorna estado falso | ⚠️ UI mente | Mitigação futura: usar 2 RPCs e cross-check; pra MVP, devnet RPC é confiável |
| Replay de assinatura de linking | ❌ Não | Nonce inclui timestamp, TTL 15min, `consumed_at` registra uso |

### O que o bot operator NÃO PODE fazer

Mesmo com acesso total ao servidor + fee-payer key:
- ❌ Mover fundos sem assinatura dos members
- ❌ Aprovar uma proposta em nome de um member
- ❌ Linkar arbitrariamente a wallet de alguém ao seu Telegram (precisa da chave privada do member pra assinar nonce)
- ❌ Mudar o status onchain de uma proposta (sem votos suficientes)

## Linking — verificação

[packages/core/src/link-service.ts](../packages/core/src/link-service.ts) → `confirmLink`:

```ts
// 1. Action existe e não foi consumida
if (!action || action.consumed_at) return error;

// 2. Nonce não expirou (timestamp embedded)
if (!isNonceFresh(opts.nonce)) return error;

// 3. Assinatura é válida pra esse pubkey + esse nonce
const valid = verifySignedMessage({
  pubkey, message: nonce, signatureBase58
});  // → nacl.sign.detached.verify

// 4. Pubkey é member de alguma DAO
const member = await db.from("members").select().eq("pubkey", pubkey);
if (!member) return error;

// 5. Cria channel_link, marca action consumed, audit log
```

**Por que isso funciona**: só quem tem a chave privada da wallet `pubkey` consegue produzir uma `signature` válida do nonce. O nonce muda a cada request e expira em 15min, então uma sig capturada não serve depois.

## Aprovação — verificação

[packages/core/src/approval-service.ts](../packages/core/src/approval-service.ts) → `handleButton`:

```ts
// Verificar se o member que clicou é mesmo o destinatário do botão
const link = await channelLinkRepo.findByExternalId(db, cb.channel, cb.user.externalId);
if (!link || link.member_id !== pending.member_id) {
  return "Esse botão não é pra você";
}
```

Mesmo com payload `approve:abc123` exposto na mensagem (Telegram não criptografa), só o member dono daquele `pending_action` consegue progredir o fluxo. Outros usuários no mesmo grupo veem o botão mas, ao clicar, recebem o erro acima.

## Audit trail

Todas as ações sensíveis vão pra `audit_log` ([03-data-model.md](03-data-model.md)). Imutável (append-only), com timestamp, ator (`member_id`), ação, e detalhes JSON.

Para auditar uma DAO:
```sql
SELECT created_at, action, details
FROM audit_log
WHERE dao_id = '<dao-uuid>'
ORDER BY created_at DESC;
```

Cada `payment.proposed` tem `paymentId` que liga a `payments.proposal_pda` — e dali é só ir no Solscan ver a tx onchain. Cadeia inteira reconstruível.

## Fee payer — gestão de SOL

Risco: fee-payer fica sem SOL, bot trava. Mitigações:

- **Devnet**: airdrop quando precisar (`solana airdrop 2 ... --url devnet`)
- **Mainnet (roadmap)**: monitor de saldo + alerta + auto-refill de uma wallet master

Risco: fee-payer secret key vazada. Mitigações:

- **Hackathon**: `.env` em `.gitignore`, README orienta uso
- **Mainnet (roadmap)**: HSM ou KMS (AWS KMS, Google Cloud KMS), assinatura via API. Roteiro: separar fee-payer (subsidia rent, pequeno saldo SOL) de executor (assina vaultTransactionExecute, isolado).

## Limites conhecidos do MVP

- ❌ **Sem rate limiting** — um user pode spammar `/pay` e enchugar `transactionIndex` (apesar de não conseguir executar)
- ❌ **Sem spending limits** — qualquer member pode propor qualquer valor (limite vai ser do quanto há no vault)
- ❌ **Sem 2FA adicional** — Telegram account hack = bot pensa que é o user. Mitigação: a aprovação ainda exige Phantom mobile + chave privada
- ❌ **Sem rotação de fee-payer automática** — se vazar, ação manual
- ❌ **HTTP, não HTTPS, no dev** — ngrok dá HTTPS automaticamente. Em prod precisa.
- ❌ **Sem whitelist de destinos** — `/pay` aceita qualquer pubkey. Mitigação no roadmap: spending policies por contato.

## Considerações de privacidade

- Telegram user IDs são armazenados em claro em `channel_links.external_id`
- Pubkeys onchain são públicas (não há nada a esconder)
- Memos `/pay ... memo "..."` ficam no DB **e onchain** (são embarcados no `vaultTransactionCreate.memo`) — alertar usuário a não colocar PII
- `audit_log.details` é JSONB livre — cuidado com PII

## Quando precisar de revisão de segurança

Antes de qualquer mudança que toque:
- Verificação de assinatura ([signature.ts](../packages/core/src/signature.ts))
- `handleButton` auth check ([approval-service.ts](../packages/core/src/approval-service.ts))
- `confirmLink` auth check ([link-service.ts](../packages/core/src/link-service.ts))
- Fee-payer permissões no Squads
- Endpoints HTTP (`/api/sign/*`, `/api/link/*`)

Use `/security-review` neste repo antes de merge dessas mudanças.
