# PayBot

> **DAO payroll via Telegram on Solana.**
> Squads multisig, but you approve from your phone. Self-custody, by construction.

[![Solana Frontier Hackathon 2026](https://img.shields.io/badge/Solana_Frontier-2026-9945FF)](https://colosseum.com/frontier)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Built with Squads v4](https://img.shields.io/badge/Built_with-Squads_v4-14F195)](https://squads.so)

---

## TL;DR for judges

> **Squads multisig holds $600M+ in DAO treasuries on Solana. Approving a payment today means opening the desktop app and clicking through three screens. PayBot turns that into one Telegram button + one Phantom-mobile signature.** The bot is a Squads member with `Proposer + Executor` permissions only — it can never vote on its own, so it cannot move funds without member signatures. Pure self-custody, end to end.

📂 Tour the spec docs in [`/specs`](./specs) — the source of truth for the product.
🎬 Demo video script in [`docs/DEMO_VIDEO_SCRIPT.md`](./docs/DEMO_VIDEO_SCRIPT.md).
🏛️ Architecture deep-dive in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## The problem

Squads holds **$600M+** in treasury for DAOs and crypto teams on Solana. It's the multisig standard. But approving a transaction means opening the desktop app, connecting a wallet, navigating multiple screens. So payroll cycles drag for days — signers travel, miss the dashboard, forget.

## The fix

PayBot puts the entire Squads flow inside Telegram (and WhatsApp, soon).

- Propose a payment with a chat command: `/pay 500 USDC para @joao`
- Co-signers get a message with **Approve / Reject** buttons
- Tap → Phantom mobile opens → sign → done
- Bot auto-executes when threshold is reached, drops the receipt in chat

**Self-custody is preserved.** PayBot never holds keys. Every approval is a transaction the user signs in Phantom — we just pre-build it and sponsor the network fee for UX.

## Demo

🎥 **3-min walkthrough** — see [DEMO_VIDEO_SCRIPT.md](./docs/DEMO_VIDEO_SCRIPT.md) for the storyboard
🤖 **Live on devnet** — bot URL on the [submission page](./docs/SUBMISSION.md)
🌐 **Landing page** — see `apps/landing/`

---

## How it works

```
┌─────────────┐       ┌──────────────┐       ┌─────────────────┐
│  Telegram   │ ───►  │   PayBot     │ ───►  │ Squads v4       │
│  / WhatsApp │ ◄───  │  (this repo) │ ◄───  │ (Solana onchain)│
└─────────────┘       └──────────────┘       └─────────────────┘
                              │
                              ▼
                      ┌──────────────┐
                      │   Phantom    │ ← user signs here
                      │   (mobile)   │
                      └──────────────┘
```

1. **`/link`** — user signs a nonce with Phantom; we verify and link their Telegram ID to their wallet.
2. **`/pay`** — bot constructs a USDC `TransferChecked` ix from the vault PDA, wraps it in a Squads `vaultTransactionCreate` + `proposalCreate`. Pays the rent fee, never signs as a member.
3. **Approve button** — bot generates a Solana Pay deeplink with the pre-built `proposalApprove` tx. Phantom mobile opens, shows the tx, user signs and broadcasts.
4. **Auto-execute** — when threshold is met, bot calls `vaultTransactionExecute` (bot is a member with Executor-only permissions, can't propose or vote alone).
5. **Receipt** — bot edits the original message with ✅ and a Solscan link.

## Architecture

PayBot is a TypeScript monorepo. The key design choice: **channel-agnostic core**. Adding a new messaging channel (Discord, SMS, Slack) is ~150 lines.

```
paybot/
├── apps/
│   ├── bot-telegram/     # Telegraf adapter + Express server
│   ├── bot-whatsapp/     # Evolution API adapter (Phase 2 stub, ready)
│   └── landing/          # Next.js marketing page
├── packages/
│   ├── core/             # PaymentService, ApprovalService, LinkService
│   ├── solana/           # Squads SDK wrapper, Solana Pay link builder
│   ├── db/               # Supabase schema + repositories
│   └── messaging/        # MessagingAdapter interface (the contract)
```

| Package | Role |
|---|---|
| `messaging` | Defines `MessagingAdapter` interface — the channel contract. |
| `core` | All business logic. Knows nothing about Telegram or WhatsApp. |
| `solana` | Squads v4 wrapper, USDC ix builder, Solana Pay deeplinks. |
| `db` | Supabase Postgres schema + typed repositories. |
| `bot-telegram` | Telegraf-based adapter implementing `MessagingAdapter`. |
| `bot-whatsapp` | Evolution API adapter (same interface, drop-in). |

## Quick start

### Prerequisites
- Node 20+, pnpm 9+
- A Squads multisig on devnet (create one at [devnet.v4.squads.so](https://devnet.v4.squads.so/))
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- A Supabase project (free tier works)

### Install
```bash
pnpm install
cp .env.example .env
# Fill in TELEGRAM_BOT_TOKEN, SUPABASE_*, FEE_PAYER_SECRET_KEY, DEMO_MULTISIG_PDA
```

### Setup database
```bash
# Run packages/db/src/schema.sql in your Supabase SQL Editor
```

### Generate fee payer wallet
```bash
solana-keygen new --outfile ./fee-payer.json
solana airdrop 2 $(solana-keygen pubkey ./fee-payer.json) --url devnet
# Copy the secret key (JSON array) into FEE_PAYER_SECRET_KEY in .env
```

### Test Squads integration
```bash
pnpm test:squads
# Validates: RPC connection, multisig read, USDC ix construction
# Set PROPOSE_LIVE=1 to actually create a proposal onchain
```

### Run
```bash
pnpm dev:telegram    # bot at long-polling + http server :3000
pnpm dev:landing     # next.js landing :3001
```

For Solana Pay deeplinks to work from Phantom mobile, you need a public URL:
```bash
ngrok http 3000
# Set APP_BASE_URL to the ngrok URL in .env
```

## Why this is a Public Good

- **Open source AGPL-3.0** — derivative work must stay open
- **Interoperable** — works with any existing Squads multisig
- **Composable** — `MessagingAdapter` is a clean contract; community can add Discord, SMS, etc.
- **Non-custodial** — code mathematically cannot move funds without member signatures
- **No token, no rent extraction** — sponsor fees come from a tiny SOL float; protocol charges nothing

## Roadmap (post-hackathon)

- [ ] Mainnet support
- [ ] WhatsApp full implementation (Evolution API path is wired, needs button polyfill)
- [ ] Spending limits ("max $1k/day no approval needed")
- [ ] Time-locked transfers ("pay João every 1st of the month")
- [ ] Multi-token (SOL, JUP, BONK, any SPL)
- [ ] Self-hostable Docker compose

## Built with

- [Squads Protocol v4](https://squads.so) — multisig program (formally verified, audited)
- [Solana Pay](https://solanapay.com) — transaction-request spec for mobile signing
- [Telegraf](https://telegraf.js.org) — Telegram bot framework
- [Supabase](https://supabase.com) — Postgres + auth
- [Next.js 14](https://nextjs.org) — landing page

## License

[AGPL-3.0](LICENSE) — see file for terms.

## Acknowledgments

Submitted to the [Solana Frontier Hackathon 2026](https://colosseum.com/frontier) — Public Goods track.

Built solo over hackathon week.

Squads v4 is the foundation we stand on. This project would not exist without their open-source contribution to the Solana ecosystem. Solana Pay's transaction-request spec is what makes mobile self-custody approval possible at all.
