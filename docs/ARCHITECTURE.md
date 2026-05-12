# Architecture

> Detailed technical design of PayBot. For the elevator pitch, see the [README](../README.md).

## Goals & non-goals

### Goals
- **Self-custody preservation** — PayBot must be unable to move funds unilaterally
- **Mobile-first UX** — every approval flow must work fully on a phone
- **Channel-agnostic** — adding Discord, SMS, or in-game chat must require zero changes to business logic
- **Auditable** — every action onchain or off has a paper trail
- **Composable** — built on existing primitives (Squads), not a parallel system

### Non-goals (for the hackathon submission)
- Mainnet hardening (devnet only)
- Custodial mode (we deliberately don't ship one)
- Spending limits, time-locks, batches (Squads v4 supports them; we expose them post-hackathon)
- A dashboard web app (the bot is the product)

## Trust model

There are three actors:

| Actor | What they hold | What they can do |
|---|---|---|
| **Member** (DAO signer) | Their own private key (in Phantom) | Propose, vote, cause execution. The only one who can sign as a member. |
| **PayBot** | A "fee-payer" wallet, possibly a member with `Executor` permission only | Pay rent fees. Build transactions. Submit pre-signed approval/reject tx for the member to add their signature. Trigger `vaultTransactionExecute` once threshold is reached. |
| **Squads program** | The on-chain authority | Source of truth for who's a member, what the threshold is, and which proposals passed. |

### Threats and mitigations

- **PayBot compromise.** If our infra is breached, the worst an attacker can do is:
  - Spam proposals (DAO members reject)
  - Refuse to relay approval messages (DAO uses Squads UI directly as fallback)
  - **Cannot** approve, vote, or move funds — never has member keys
- **MITM on Solana Pay deeplink.** Tx is built server-side, served over HTTPS, signed in user's wallet. User sees the destination + amount in Phantom before signing.
- **Replay attacks on link nonces.** Nonces include a timestamp; we reject if older than 15 minutes (`signature.ts:isNonceFresh`).
- **Bot impersonation.** Channel-link rows include the cryptographic proof (signed nonce + signature). Anyone can audit.

## Data flow: a payment, end to end

```
1. Alice on Telegram:
   Alice → "/pay 500 USDC para @bob memo 'consulting'"
   ↓
   TelegramAdapter.onCommand
   ↓
   parseCommand() → { kind: "pay", amount: 500, ... }
   ↓
   PaymentService.propose(intent, ctx):
     - resolve @bob via contacts table → bob_pubkey
     - SquadsClient.buildUsdcTransferIx({ vault, dest: bob_pubkey, amount: 500 })
     - SquadsClient.proposePayment() → vaultTransactionCreate + proposalCreate
       (signed by fee-payer; transactionIndex from getMultisig())
     - paymentRepo.create() → Postgres row
     - notifySigners(): for each member with channel_link, send msg + buttons
   ↓
   Alice gets: "✅ Proposta criada! Aguardando assinaturas."

2. Carol (another signer) on Telegram:
   Carol receives: "💸 Nova proposta: 500 USDC → @bob ... [✅ Aprovar] [❌ Rejeitar]"
   Carol taps "✅ Aprovar"
   ↓
   TelegramAdapter.onButton (callback_query event)
   ↓
   ApprovalService.handleButton:
     - resolve channel_link by user.externalId → carol_member_id
     - find pending_action by action_id, validate ownership
     - SquadsClient.buildApproveTx({ multisig, txIndex, member: carol_pk })
       returns a base64 tx, fee-payer pre-signed, missing carol's sig
     - persist tx in pending_actions.serialized_tx
     - reply with "Abrir Phantom: [solana:https://app.../api/sign/approve/abc123]"
   ↓
   Carol taps the link → Phantom opens
   ↓
   Phantom GET /api/sign/approve/abc123 → metadata { label, icon }
   Phantom POST /api/sign/approve/abc123 → { transaction: "<base64>" }
   ↓
   Phantom shows tx preview (Squads proposalApprove ix). Carol confirms.
   Phantom adds Carol's signature, broadcasts.
   ↓
   Phantom POST /api/sign/approve/abc123/broadcast { signature: "<sig>" }
   ↓
   ApprovalService.onSignatureReceived(actionId, sig):
     - mark pending_action consumed
     - SquadsClient.getProposal() → check if status == "Approved"
     - if yes and threshold met → tryExecute() → vaultTransactionExecute
     - update payments.status = "executed", store execution_signature
     - notifyOutcome() → edit all original chat messages: "✅ Pagamento executado!"
```

## Directory layout

```
paybot/
├── packages/messaging/    # The interface (no impl)
├── packages/solana/       # Squads SDK wrapper, Solana Pay builder
├── packages/db/           # Supabase schema, typed repos
├── packages/core/         # PaymentService, ApprovalService, LinkService
├── apps/bot-telegram/     # TelegramAdapter + Express server (deeplink endpoints)
├── apps/bot-whatsapp/     # WhatsAppAdapter (Evolution API) — stub
├── apps/landing/          # Next.js public site
└── apps/n8n-workflows/    # Optional: n8n flows for sponsorship/automations
```

## Why a `MessagingAdapter` interface?

The temptation is to write the bot directly against Telegraf. We resist for two reasons:

1. **WhatsApp is on the roadmap.** Evolution API works very differently (no inline buttons natively, no message edits). A clean interface forces us to design for the lowest common denominator from day one — and we get a free abstraction for any future channel.

2. **Testability.** With the interface, we can ship a `MockAdapter` in tests, drive `PaymentService` directly, and assert on `sendMessage` calls without touching real Telegram APIs.

Adding a new channel is a 4-step recipe:
1. Implement `MessagingAdapter` (sendMessage, editMessage, setHandlers, start, stop)
2. Translate inbound platform events into `IncomingMessage` / `ButtonCallback`
3. Plug the new adapter into `adapters` map in the entrypoint
4. (Optional) handle channel-specific quirks (e.g., WhatsApp button-polyfill via numbered text)

## Database design

See [`packages/db/src/schema.sql`](../packages/db/src/schema.sql) for the full DDL.

Highlights:
- **Multi-tenant from day 1.** Every row scoped by `dao_id`. Adding multi-DAO support later would be a nightmare; doing it now costs nothing.
- **`channel_links` is a junction table.** A member can be linked to both Telegram and WhatsApp simultaneously. Same `member_id`, different `channel`s.
- **`pending_actions` is short-lived state.** 15-minute TTL. Used to bridge async flows (button click → wallet sign → broadcast).
- **`audit_log` for governance.** DAOs care about who proposed/approved/executed, when. We log everything.

## Onchain footprint

| Operation | What we sign | Who pays |
|---|---|---|
| `vaultTransactionCreate` | Fee-payer | Fee-payer |
| `proposalCreate` | Fee-payer | Fee-payer |
| `proposalApprove` (per signer) | **User** (in Phantom) | Fee-payer |
| `proposalReject` | **User** (in Phantom) | Fee-payer |
| `vaultTransactionExecute` | Fee-payer (as Executor member) | Fee-payer |

The fee-payer SOL float is the only operating cost. Order of magnitude: $0.0001 per payment.

## Failure modes & retries

- **Phantom never broadcasts.** `pending_actions.expires_at` cleans it up after 15 min. The original chat message stays, the user can re-tap the button.
- **Threshold approve, but execute fails.** Logged to `audit_log` as `payment.execution_failed`. `payments.status = "failed"`. Members can retry via the Squads UI (the proposal stays in "Approved" state onchain, just unexecuted).
- **RPC node down.** Bot retries with exponential backoff. Phantom hits our endpoint directly; if our server is down, the user just retries.

## Webhooks vs polling

Initial implementation uses **polling** (`getProposal()` after each user broadcast). This is simpler and good enough for the demo. For production:
- Use Helius webhooks on `transaction` events filtered to the multisig PDA
- Cuts latency from ~1s to ~250ms after broadcast confirms

The polling vs webhook switch is a one-line change in `ApprovalService.onSignatureReceived`.
