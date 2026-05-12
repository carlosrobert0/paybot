# 03 — Modelo de Dados

Schema canônico em [packages/db/src/schema.sql](../packages/db/src/schema.sql). Multi-tenant desde o dia 1: cada linha (exceto `audit_log` global) tem `dao_id`.

## Diagrama de relações

```
                              ┌────────┐
                              │ daos   │
                              └────┬───┘
                                   │
            ┌──────────────────────┼─────────────────────┐
            │                      │                     │
       ┌────▼────┐            ┌────▼─────┐         ┌─────▼────┐
       │ members │            │ contacts │         │ payments │
       └────┬────┘            └──────────┘         └────┬─────┘
            │                                            │
   ┌────────┼─────────────┐                              │
   │        │             │                              │
   ▼        ▼             ▼                              ▼
┌────────┐ ┌──────────┐ ┌──────────────────┐  ┌──────────────────┐
│channel_│ │ pending_ │ │  payment_        │  │ pending_         │
│ links  │ │ actions  │ │  messages        │  │ actions (linked) │
└────────┘ └──────────┘ └──────────────────┘  └──────────────────┘

(audit_log: linkado a daos + members opcionalmente, vive ao lado)
```

## Tabelas

### `daos`
Uma linha por DAO usando o PayBot.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | gerado |
| `name` | text | "Acme DAO" |
| `multisig_pda` | text **unique** | base58 do multisig Squads |
| `vault_pda` | text | derivado do multisig (vault index 0), cached |
| `threshold` | int | mirror onchain |
| `created_at` | timestamptz | |

Índice: `idx_daos_multisig (multisig_pda)`.

### `members`
Wallet que é membro do Squads multisig de uma DAO.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `dao_id` | uuid FK → daos | cascade |
| `pubkey` | text | base58 |
| `display_name` | text | opcional, pra UX |
| `created_at` | timestamptz | |

Constraint: `unique (dao_id, pubkey)` — mesma wallet pode estar em DAOs diferentes.

Membro especial: o **fee-payer do bot** também é cadastrado como `member` mas com permissões onchain Proposer-only + Executor-only (no Squads), nunca Voter.

### `channel_links`
Liga um usuário de Telegram/WhatsApp a uma wallet (`member`) via prova criptográfica.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `member_id` | uuid FK → members | cascade |
| `channel` | text | check in `('telegram', 'whatsapp')` |
| `external_id` | text | Telegram `user_id` ou WhatsApp `+5511...` |
| `external_username` | text | opcional, display |
| `link_proof_signature` | text | base58 da assinatura do nonce |
| `link_proof_nonce` | text | nonce assinado, formato `PayBot-link-<random>-<ts>` |
| `linked_at` | timestamptz | |

Constraint: `unique (channel, external_id)` — um Telegram ID = uma wallet.

Índices: lookup por `(channel, external_id)` e por `member_id`.

### `contacts`
Address book por DAO. Permite `/pay 500 USDC para @joao` mesmo se `@joao` não é membro do multisig.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `dao_id` | uuid FK → daos | cascade |
| `nickname` | text | "joao" sem `@`, lowercase |
| `pubkey` | text | base58 |
| `added_by_member_id` | uuid FK → members | set null on delete |
| `created_at` | timestamptz | |

Constraint: `unique (dao_id, nickname)`.

### `payments`
Uma linha por proposta de pagamento. Espelha onchain.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `dao_id` | uuid FK → daos | cascade |
| `proposed_by_member_id` | uuid FK → members | set null |
| `destination_pubkey` | text | base58 |
| `destination_label` | text | "joao" se veio de contacts |
| `amount` | numeric(20, 6) | USDC com 6 decimais — `500` = 500 USDC |
| `token_mint` | text | base58 do mint (USDC devnet por enquanto) |
| `memo` | text | opcional |
| `transaction_index` | bigint | índice Squads (incrementado a cada proposta) |
| `transaction_pda` | text | endereço da vault tx onchain |
| `proposal_pda` | text **unique** | endereço da proposal account onchain |
| `status` | text | `pending` \| `approved` \| `rejected` \| `executed` \| `cancelled` \| `failed` |
| `execution_signature` | text | sig da tx de execução, populado quando `status='executed'` |
| `source_channel` | text | `telegram` \| `whatsapp` |
| `source_chat_id` | text | onde foi proposto |
| `source_message_id` | text | mensagem original do `/pay` |
| `created_at`, `updated_at` | timestamptz | |

Índices: `dao_id`, `proposal_pda`, e parcial em `status='pending'`.

**Status como mirror, não fonte.** A verdade é a Squads proposal account onchain. Atualizamos o DB via `ApprovalService.onSignatureReceived()` que lê o estado.

### `payment_messages`
Pra cada signatário notificado, registra a mensagem inline-button enviada — pra editar quando o status muda ("✓ Approved by Maria", "✅ Pagamento executado").

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `payment_id` | uuid FK → payments | cascade |
| `member_id` | uuid FK → members | cascade |
| `channel` | text | |
| `chat_id` | text | onde a mensagem foi enviada |
| `message_id` | text | id da mensagem no canal |
| `sent_at` | timestamptz | |

Constraint: `unique (payment_id, member_id)` — uma mensagem por par.

### `pending_actions`
Tokens de curta duração (15 min TTL) pra deeplinks de assinatura. Quando o usuário clica em "Aprovar":

1. Cria-se uma `pending_action` com `action_id` curto
2. Url do deeplink usa `action_id` (não expõe `payment_id` ou `member_id` na URL)
3. Quando Phantom busca a tx, server lookup por `action_id` → retorna `serialized_tx`
4. Após broadcast, `consumed_at` e `signature` são populados

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `action_id` | text **unique** | URL-safe, curto |
| `action_type` | text | `approve` \| `reject` \| `link` |
| `payment_id` | uuid FK → payments (nullable) | null pra `link` |
| `member_id` | uuid FK → members (nullable) | null pra `link` (member ainda não conhecido) |
| `serialized_tx` | text | base64 da tx, populado lazy quando o botão é clicado |
| `expires_at` | timestamptz | |
| `consumed_at` | timestamptz | null = ainda pode ser usado |
| `signature` | text | sig do broadcast (populado depois) |
| `created_at` | timestamptz | |

Índice parcial: `idx_pending_actions_expiry on (expires_at) where consumed_at is null` — pra cleanup eficiente.

### `audit_log`
Trilha de auditoria pra governança da DAO e auditabilidade.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `dao_id` | uuid FK → daos (nullable) | cascade |
| `member_id` | uuid FK → members (nullable) | set null |
| `action` | text | string canônica (ver abaixo) |
| `details` | jsonb | payload arbitrário |
| `created_at` | timestamptz | |

Índice: `idx_audit_dao on (dao_id, created_at desc)` — list timeline por DAO.

#### Ações usadas hoje
- `payment.proposed` — details: `{paymentId, amount, destination}`
- `payment.approve.requested` — details: `{paymentId, actionId}`
- `payment.reject.requested` — details: `{paymentId, actionId}`
- `payment.execution_failed` — details: `{paymentId, error}`
- `channel.linked` — details: `{channel, externalId}`

## Convenções

- **Pubkeys** sempre em base58 (32–44 chars). Validados via `new PublicKey(s)` antes de gravar.
- **Amounts** em decimal humano (`numeric(20,6)`). Conversão pra raw units (× 10^6) só no momento de construir a instruction USDC.
- **`transaction_index`** é `bigint` (Squads suporta até `u64`). Convertemos pra string no DB pra evitar overflow JS.
- **Timestamps** em UTC (`timestamptz default now()`).
- **RLS desabilitado** — acesso só via `service_role` key do Supabase (server-side). Quando rolar dashboard web, ativar e adicionar policies.

## Repositórios tipados

Acesso ao DB é sempre via funções repo expostas em `@paybot/db`:

```ts
import {
  daoRepo, memberRepo, channelLinkRepo, contactRepo,
  paymentRepo, paymentMessageRepo, pendingActionRepo, auditRepo,
  createDb, type Db,
} from "@paybot/db";

const db = createDb();
const dao = await daoRepo.findByMultisig(db, multisigPda);
```

Cada repo expõe `findBy*`, `create`, `update*` etc — assinatura visível em `packages/db/src/`.

## Migration policy

Não há sistema de migration formal ainda. `schema.sql` é roda-de-uma-vez via Supabase SQL Editor. Pós-MVP: adicionar Drizzle ou Supabase migrations.

Mudanças no schema durante o hackathon: editar `schema.sql`, rodar manualmente no Supabase, atualizar tipos em `packages/db/src/`.
