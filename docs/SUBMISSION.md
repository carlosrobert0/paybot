# Colosseum Submission Guide

> Tudo que vai na submissão final. Copia/cola nos campos da plataforma Colosseum.

## Tracks pra submeter

Submeta nos **dois**:
1. **Main track** (concorre aos $10k das top 20)
2. **Public Goods track** (concorre ao $10k de "most complete public goods")

PayBot é AGPL-3.0, integra com infra existente (Squads), e expande UX pra todo o ecossistema. É public goods natural.

---

## Project name
PayBot

## Tagline (1 linha)
DAO payroll via Telegram on Solana. Squads multisig, mobile-native.

## Short description (~280 chars, tipo um tweet)
PayBot is a Telegram-first interface for Squads multisig on Solana. Propose a USDC payment in chat, co-signers approve with a tap, Phantom mobile signs, bot auto-executes. Self-custody preserved. AGPL-3.0 public good.

## Full description (~500 palavras)

**The problem.** Squads holds over $600M for crypto teams and DAOs on Solana. It's the multisig standard. But every approval requires opening the desktop app, connecting a wallet, navigating the UI. Signers travel, miss the dashboard, forget. Payroll cycles drag for days.

**The fix.** PayBot moves the entire Squads approval flow into Telegram (with WhatsApp wired and ready). A treasury operator types `/pay 500 USDC para @joao` — the bot creates a Squads vault transaction and proposal, then pings every co-signer with a message and an "Approve" button. Tap the button, Phantom mobile opens with the pre-built `proposalApprove` transaction, sign, broadcast. When the threshold is reached, PayBot auto-executes and drops the receipt back in chat.

**Self-custody by construction.** PayBot never holds member keys. The bot is, optionally, a member of the multisig with `Executor`-only permission — it cannot propose, vote, or move funds alone. Every approval is a transaction the user signs in their own wallet via Solana Pay deeplink. The bot only pre-builds the transaction and sponsors the network fee.

**Why this wins.** Squads is brilliant infrastructure with rough mobile UX. We're not replacing it — we're surfacing it where teams already coordinate. The `MessagingAdapter` interface makes the same business logic work for Telegram, WhatsApp, Discord, SMS. Channel-agnostic from day one.

**Architecture.** TypeScript monorepo (pnpm workspaces). Packages: `messaging` (interface), `solana` (Squads v4 + Solana Pay), `db` (Supabase Postgres), `core` (channel-agnostic services). Apps: `bot-telegram` (Telegraf + Express), `bot-whatsapp` (Evolution API), `landing` (Next.js).

**What's built.**
- ✅ Full propose → approve → execute flow on Solana devnet
- ✅ Self-custody via Solana Pay deeplinks to Phantom mobile
- ✅ Telegram bot with `/start`, `/help`, `/link`, `/pay`, `/balance`
- ✅ Multi-tenant Postgres schema (multiple DAOs, members, contacts, audit log)
- ✅ Express server serving Solana Pay transaction-request endpoints
- ✅ WhatsApp adapter scaffolded (Evolution API), drop-in via `MessagingAdapter`
- ✅ Landing page

**What's next.** Mainnet hardening, spending limits exposure, time-locked schedules ("pay João every 1st"), Discord adapter, multi-token support. The architecture is sized for all of it.

**License & ethos.** AGPL-3.0. Derivative works stay open. No token, no rent extraction. Built for the builders.

## Demo video
🎥 Link: [TODO grava 3 min mostrando o fluxo end-to-end]

Roteiro do vídeo (3 minutos):
- 0:00–0:20 — Hook: "Squads tem $600M parado, mas aprovar é um inferno." Mostra UI desktop confusa.
- 0:20–0:40 — Solution: "E se aprovação fosse um botão no Telegram?" Mostra a tela do bot.
- 0:40–1:30 — Demo: `/pay 500 USDC para @joao` → cosigner recebe → tap aprovar no celular → Phantom abre → assina → bot executa → comprovante.
- 1:30–2:00 — Architecture flash: monorepo, channel-agnostic, public goods.
- 2:00–2:30 — Trust model: "Self-custody real. Pegou meu repo? Auditável. Mostro tx onchain."
- 2:30–3:00 — Vision: WhatsApp pronto, Discord/SMS planos. Public goods AGPL.

## Repository
🔗 https://github.com/<seu-handle>/paybot

## Live demo
🔗 Bot Telegram: https://t.me/<bot-username>
🔗 Landing: https://paybot.<vercel-domain>.app

## Team
Carlos — founder/builder. Background: full-stack TypeScript, automação (n8n), pagamentos (Stripe), CRM/messaging integrations. [@your-handle on X / LinkedIn]

(solo build durante a última semana do hackathon, em paralelo com trabalho)

## Built on Solana — concrete usage

- **Squads Protocol v4** (`SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf`) — propose, vote, execute via `@sqds/multisig` SDK
- **SPL Token program** — USDC `TransferChecked` instructions from vault PDAs
- **Solana Pay spec** — transaction-request endpoints for mobile wallet signing
- **Phantom mobile** — primary signer UX (any Solana Pay-compatible wallet works)
- Devnet RPC for hackathon submission; ready for Helius/Triton mainnet RPC

## What we'd do with $250k accelerator funding

1. **Mainnet hardening + audit** — isolate fee-payer from executor, add rate limits, third-party security review
2. **Self-host distro** — Docker Compose so DAOs can run their own PayBot instance
3. **Discord + Slack adapters** — same `MessagingAdapter` interface, two more channels
4. **Recurring payments** — time-locked schedules ("salário todo dia 1")
5. **Mobile app (PWA)** — for users who don't want to talk to a bot
6. **Co-marketing with Squads** — they have $600M of TVL; we make their UX 10x

## Contact
- X: [@your-handle]
- Email: [your@email]
- Telegram: [@your-handle]
