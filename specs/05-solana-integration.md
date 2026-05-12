# 05 — Integração Solana

Toda a interação onchain está em [packages/solana/src/](../packages/solana/src/). Três peças:

1. `SquadsClient` — wrapper sobre `@sqds/multisig` v2 (propose, vote, execute)
2. `buildSolanaPayLink()` — gera deeplinks `solana:` pra Phantom mobile
3. `loadSolanaConfig()` — carrega `.env` → `Connection`, `feePayer Keypair`, `usdcMint PublicKey`

## Squads v4 — modelo conceitual

Squads é um programa Solana auditado/formalmente verificado pra multisig. Conceitos relevantes:

- **Multisig account** — config (members, threshold, transactionIndex), endereçada por `multisigPda`
- **Vault PDA** — derivado do multisig + vault index (default 0). É **onde os fundos ficam**. Tokens SPL ficam no ATA do vault.
- **Members** — wallets autorizadas, cada uma com bitflags de permissão: Proposer, Voter, Executor (1 + 2 + 4 = 7 = full)
- **Transaction Index** — counter monotônico. Cada nova transaction pega `multisig.transactionIndex + 1`.
- **Vault Transaction** — tx serializada onchain, "envelope" de instruction(s) que vão executar do `vaultPda` quando aprovadas
- **Proposal account** — o objeto de votação. Status: `Draft → Active → (Approved | Rejected | Cancelled) → Executed`

Fluxo Squads canônico:
1. Member chama `vaultTransactionCreate(transactionIndex, instructions)` — registra a tx
2. Member chama `proposalCreate(transactionIndex)` — abre votação
3. Members votam: `proposalApprove(transactionIndex)` ou `proposalReject(transactionIndex)`
4. Quando approved.length >= threshold, qualquer member com permissão Executor chama `vaultTransactionExecute(transactionIndex)` → instructions rodam do vault

## Permissões do bot no multisig

O **fee-payer keypair** do PayBot precisa estar adicionado como member do multisig com permissões **Proposer-only + Executor-only** (ou seja, sem Voter). Mais detalhes em [07-security.md](07-security.md). Em código:

- Permission flags: Proposer (1) | Executor (4) = 5
- Permite: criar tx + proposal, executar quando threshold é atingido
- **Não permite**: votar — ou seja, o bot sozinho não pode mover fundos

## SquadsClient

Definição: [packages/solana/src/squads-client.ts](../packages/solana/src/squads-client.ts).

### Construção
```ts
const client = new SquadsClient(connection, feePayerKeypair);
```
A keypair é encapsulada — só `feePayerPubkey` (getter público) é exposta.

### `getMultisig(multisigPda)`
Lê estado onchain. Retorna `{ threshold, members, transactionIndex, vaultPda }`. `transactionIndex` vem como `bigint` (vem como `BN` do SDK, convertemos pra string e depois `BigInt`).

### `deriveVaultPda(multisigPda, vaultIndex = 0)`
PDA do vault — é a "conta" que segura os fundos. Usamos sempre `vaultIndex=0`.

### `buildUsdcTransferIx({vaultPda, destination, usdcMint, amount})`
Constrói SPL `TransferChecked` instruction. Calcula ATAs source (vault) e dest. Converte `amount` (decimal) pra raw units (× 10^6). Retorna `TransactionInstruction` que entra na vault transaction.

⚠️ Esta instruction tem o **vault como authority** — só roda quando a vault transaction é executada via Squads.

### `proposePayment({multisigPda, vaultPda, paymentIx, creator, transactionIndex})`
Faz dois RPC calls:
1. `multisig.rpc.vaultTransactionCreate` — fee-payer assina, registra a tx envelope
2. `multisig.rpc.proposalCreate` — fee-payer assina, abre votação

`creator` na vault tx deve ser membro com permissão Proposer (= o fee-payer). Memo: `"PayBot payment"`.

Retorna `{transactionPda, proposalPda, signature}`. Persistir esses no DB pra reconciliação.

### `buildApproveTx({multisigPda, transactionIndex, member})`
**Não envia.** Só constrói:
1. `multisig.instructions.proposalApprove` — instruction
2. Wrap em `VersionedTransaction` com `payerKey = feePayer.publicKey`
3. `tx.sign([feePayer])` — bot pré-assina como fee payer
4. Serializa em base64

Resultado: tx pronta, faltando só a assinatura do `member`. É o que vai pro Phantom mobile via Solana Pay deeplink.

### `buildRejectTx(...)` — idem mas com `proposalReject`

### `executeProposal({multisigPda, transactionIndex, executorKeypair?})`
Chama `multisig.rpc.vaultTransactionExecute`. Por default usa `feePayer` como executor (`member: feePayer.publicKey`, `signers: []`). Se passar outro `executorKeypair`, usa esse.

Lança se a proposal não está em estado Approved ou se threshold não foi atingido.

### `getProposal(multisigPda, transactionIndex)`
Lê a proposal account onchain + multisig account em paralelo. Retorna:
```ts
{
  status: ProposalStatusName,   // "Active" | "Approved" | "Rejected" | "Executed" | ...
  rawStatus: ProposalStatusName,// status bruto vindo do account
  approved: PublicKey[],
  rejected: PublicKey[],
  cancelled: PublicKey[],
  threshold: number,
  numVoters: number,            // members com permissão Voter (bit 2)
  proposalPda: PublicKey,
}
```

⚠️ **Squads V4 usa lazy state updates.** O campo `proposal.status` raw **não muda automaticamente** quando o threshold é atingido — fica `Active` até alguém chamar execute. Por isso `getProposal` computa o **status efetivo**:
- Se `rawStatus` é terminal (Executed/Cancelled/Rejected) → usa direto
- Se `approved.length >= threshold` → "Approved"
- Se `rejected.length > numVoters - threshold` → "Rejected" (impossível atingir threshold)
- Senão → "Active"

Esse `status` efetivo é o que `ApprovalService.checkAndExecute` usa pra decidir se executa.

## Fee payer model

| Papel | Quem | Por quê |
|---|---|---|
| **Fee payer da rede** (paga lamports da tx) | `FEE_PAYER_SECRET_KEY` | UX zero-SOL pros usuários |
| **Proposer no Squads** | mesmo keypair | Assina `vaultTransactionCreate` + `proposalCreate` |
| **Executor no Squads** | mesmo keypair | Auto-execute quando threshold atinge |
| **Voter / signatário** | wallets dos usuários | self-custody |

Para hardening em mainnet, o roadmap separa fee-payer de executor (dois keypairs, executor isolado em HSM) — mas pro hackathon, um keypair só.

Fee payer precisa de **SOL na devnet**. Setup:
```bash
solana-keygen new --outfile ./fee-payer.json
solana airdrop 2 $(solana-keygen pubkey ./fee-payer.json) --url devnet
```

## Solana Pay deeplinks

Spec: https://docs.solanapay.com/spec — protocolo de URL pra wallets mobile abrirem e processarem transações.

### Builder
[packages/solana/src/solana-pay.ts](../packages/solana/src/solana-pay.ts):
```ts
buildSolanaPayLink({ appBaseUrl, actionId, actionType }): string
// → "solana:https://your-app/api/sign/approve/abc123"
```

Retorna URL com prefixo `solana:` que, quando clicada de um celular com Phantom instalado, abre o wallet.

### Endpoints HTTP

Implementados em [apps/bot-telegram/src/server.ts](../apps/bot-telegram/src/server.ts).

#### `GET /api/sign/:actionType/:actionId`
Phantom faz GET pra metadata. Retorna:
```json
{
  "label": "PayBot",
  "icon": "<url>"
}
```

#### `POST /api/sign/:actionType/:actionId`
Phantom faz POST com `{ account: "<userPubkey>" }`. Server:
1. Lookup `pending_action` por `action_id`
2. Verifica `expires_at` e `consumed_at`
3. Retorna `{ transaction: "<base64>" }` (a tx pré-assinada pelo fee-payer)

Phantom mostra a preview da tx pro usuário, ele aprova → Phantom adiciona a sig do member → broadcasta.

#### `POST /api/sign/:actionType/:actionId/broadcast` (opcional)
Algumas integrações Phantom fazem callback após broadcast. Marca `consumed_at` e dispara `ApprovalService.onSignatureReceived(actionId, signature)`.

#### `GET /link/:actionId?ch=...&u=...`
Página HTML pra fluxo de linking — embute o nonce, conecta Phantom via window adapter (desktop) ou deeplink (mobile), pede assinatura de mensagem.

#### `POST /api/link/:actionId/confirm`
Body: `{ pubkey, signatureBase58, nonce }`. Server chama `LinkService.confirmLink(...)`. Verifica:
1. Nonce não expirou (15 min)
2. Assinatura é Ed25519 válida pro pubkey
3. Pubkey é member de alguma DAO
4. Cria `channel_link`

## Reconciliação onchain → DB

Após o usuário broadcastar a aprovação, o status onchain muda mas o DB ainda mostra `pending`. Estratégias:

### MVP: poll
`ApprovalService.onSignatureReceived(actionId, signature)`:
1. Marca `pending_action.consumed_at`
2. Chama `squads.getProposal(...)` → lê status
3. Se Approved → `paymentRepo.updateStatus("approved")` → `tryExecute()` → execute → marca `executed`
4. Se Rejected → marca rejected + `notifyOutcome`

### Roadmap: Helius webhooks
Setar webhook em Helius pra mudanças na proposal account. Quando dispara → POST no nosso endpoint → mesmo flow. Reduz latência de ~15s pra ~3s.

Variáveis: `HELIUS_API_KEY`, `HELIUS_WEBHOOK_SECRET`.

## USDC mint

Devnet USDC mint: `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (em `.env.example` como `USDC_MINT_DEVNET`).

Para mainnet (roadmap): `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.

Pra testar com USDC devnet, fundar o vault:
1. Vá em `https://spl-token-faucet.com/?token-name=USDC-Dev`
2. Cole o pubkey do **vault PDA** (não do multisig — derive primeiro)
3. Mint algumas centenas de USDC

## Limitações conhecidas

- **Apenas vault index 0.** Squads suporta múltiplos vaults — não usamos.
- **Apenas USDC.** SOL e outros SPL = roadmap. USDC tem 6 decimais; outros tokens têm decimais variáveis (precisaria query do mint).
- **Sem batch.** Cada `/pay` cria uma proposal. Squads suporta múltiplas instructions por tx — futuro: `/payroll` que junta N pagamentos numa proposal só.
- **Sem ephemeral signers.** Passamos `ephemeralSigners: 0` em `vaultTransactionCreate`. Suficiente pra USDC transfers; outros casos (mintar NFT etc) precisariam.
