# PayBot — Demo Guide

> Para revisores Colosseum: este documento mostra o **estado já provisionado** da demo na Solana devnet e o roteiro mais rápido pra avaliar o projeto.

## TL;DR

PayBot é um bot Telegram que faz **propose → approve → execute** num multisig Squads V4 onchain. Todo o fluxo já está provisionado na **devnet** com um multisig real 2-de-3, vault fundado, e DAO bootstrapped no Supabase. O bot está em `@paybot_colosseum_bot`.

A demo completa (90s) está no [release v0.1.0-demo](https://github.com/carlosrobert0/paybot/releases/tag/v0.1.0-demo).

## Estado onchain (devnet)

| Recurso | Endereço | Link |
|---|---|---|
| **Squads V4 Multisig** | `62YtgNJEK1cW9zseupe8o8z5onaHLibB8x1RZK36zth2` | [Explorer](https://explorer.solana.com/address/62YtgNJEK1cW9zseupe8o8z5onaHLibB8x1RZK36zth2?cluster=devnet) |
| **Vault PDA** (treasury) | `DTxoAjWgnrSUdEMCubjnkQNCruME6iUfRMAXnDCpMj6a` | [Explorer](https://explorer.solana.com/address/DTxoAjWgnrSUdEMCubjnkQNCruME6iUfRMAXnDCpMj6a?cluster=devnet) |
| **USDC-Demo SPL mint** | `jTg99NFGYJ5fG9dkfb1UfEEJUP1EdQX4vxWgCHQi9rU` | [Explorer](https://explorer.solana.com/address/jTg99NFGYJ5fG9dkfb1UfEEJUP1EdQX4vxWgCHQi9rU?cluster=devnet) |
| **Multisig create tx** | `5FH8pdMRdCPi…2zhVixbHBb…bhqd` | [Tx](https://explorer.solana.com/tx/5FH8pdMRdCPiTwoq63a9ncuDhVa7aPUFEfxsYj9f28BBzzPDVmkF2zhVixbHBbALjn4kS8jeSAbgFadUZA24bhqd?cluster=devnet) |

### Configuração do multisig

```
Threshold: 2 of 3 signers
Members:
  [0] fee-payer (bot)    perms=5  (Proposer + Executor — NÃO vota)
  [1] Maria (Account 2)  perms=7  (All)
  [2] Carlos (Account 1) perms=7  (All)
Vault balance: 10000 USDC-Demo (6 decimals, SPL-compatible)
```

> **Self-custody verificável onchain:** o bot é Member [0] com `perms=5`. Isso significa Initiate (1) + Execute (4), mas **sem Vote (2)**. Ele não consegue aprovar pagamentos sozinho — só propor e executar quando os humanos atingirem threshold. Confirme a permissão lendo o account `Multisig` no explorer acima.

## Como avaliar em 5 minutos (sem rodar nada local)

1. **Vê o vídeo** — [release v0.1.0-demo](https://github.com/carlosrobert0/paybot/releases/tag/v0.1.0-demo) (90s)
2. **Abre o multisig no explorer** — confirma 3 members, threshold 2, vault com saldo
3. **Lê o README + specs/** — arquitetura do monorepo e contratos com o Squads SDK
4. **Verifica self-custody no código:**
   - [packages/solana/src/squads-client.ts](packages/solana/src/squads-client.ts) — bot só *constrói* as txs de approve/reject, fee-payer pré-assina como **payer**, usuário assina como **member** via Solana Pay deeplink
   - [apps/bot-telegram/src/](apps/bot-telegram/src) — onde o bot expõe endpoints `/link` e `/approve` Solana Pay

## Rodar localmente (15 min se quiser stress-test)

### Pré-requisitos
- Node 20+, pnpm 9+
- Conta Supabase (free tier)
- Conta Telegram + bot via @BotFather
- ngrok (free) para HTTPS deeplinks
- Wallet Phantom em modo devnet

### Setup

```bash
git clone https://github.com/carlosrobert0/paybot.git
cd paybot
pnpm install
cp .env.example .env
```

Preenche `.env` com:
- `FEE_PAYER_SECRET_KEY` — gera via `solana-keygen new --outfile fee-payer.json`, faz airdrop `solana airdrop 2 <pubkey> --url devnet`
- `SUPABASE_*` — cria projeto e roda [packages/db/src/schema.sql](packages/db/src/schema.sql)
- `TELEGRAM_BOT_TOKEN` — do @BotFather
- `APP_BASE_URL` — sua URL ngrok

### Criar seu próprio multisig + vault

Em vez de usar o multisig já provisionado acima, crie um seu:

```bash
# Cria Squad 2-de-3 onchain via SDK (sem precisar da UI devnet.squads.so)
pnpm tsx scripts/create-squad.ts <member1-pubkey> <member2-pubkey>

# Cria SPL token + funda vault com 10000 unidades
pnpm tsx scripts/mint-demo-token.ts

# Bootstrap DAO no Supabase
pnpm bootstrap "My DAO" "Alice:<pubkey1>" "Bob:<pubkey2>"

# Smoke test — confirma estrutura onchain
pnpm test:squads
```

### Subir o bot

Em dois terminais:

```bash
# Terminal 1: ngrok pra HTTPS
ngrok http 3000

# Cola a URL https://...ngrok-free.app no .env como APP_BASE_URL
# Terminal 2: bot
pnpm dev:telegram
```

No Telegram, manda pro seu bot:
1. `/start` — boas-vindas
2. `/link` — clica no link, conecta Phantom, assina nonce
3. `/balance` — vê 10000 USDC do vault
4. `/addcontact alice <pubkey>`
5. `/pay 50 USDC to @alice` — cria proposal onchain
6. Aprovação: tap "✅ Approve" → Phantom mobile abre via Solana Pay → assina
7. Quando threshold = 2 atingido, bot executa automaticamente
8. Mensagem original é editada pra "✅ Payment executed! 🔗 View on-chain"

## Por que isso importa

- **Squads tem $600M+ TVL** e domina multisig em Solana. Aprovar custa abrir o desktop app a cada ciclo de payroll.
- **Self-custody real** — chaves nunca tocam o bot. Bot é `perms=5` (não vota). Toda assinatura é Solana Pay deeplink → Phantom mobile.
- **Channel-agnostic** — `MessagingAdapter` interface em [packages/messaging/](packages/messaging/) permite Telegram hoje, WhatsApp (já scaffolded em [apps/bot-whatsapp/](apps/bot-whatsapp/)), Discord, SMS amanhã com a mesma `core` logic.
- **AGPL-3.0** — derivativos ficam abertos, sem rent extraction.

## Arquitetura

```
packages/
  messaging/   # MessagingAdapter interface (Channel, IncomingMessage, ...)
  solana/      # Squads v4 SDK wrapper + Solana Pay endpoints + USDC transfer ix
  db/          # Supabase Postgres (multi-tenant: DAOs, members, contacts, audit)
  core/        # PaymentService, ApprovalService, LinkService — channel-agnostic
apps/
  bot-telegram/   # Telegraf + Express
  bot-whatsapp/   # Evolution API adapter (scaffolded)
  landing/        # Next.js
scripts/
  create-squad.ts       # Multisig V4 onchain via SDK
  mint-demo-token.ts    # SPL token + vault funding
  bootstrap-dao.ts      # DAO + members no DB
```

Specs detalhadas em [specs/](specs/).

## Contato

- GitHub: [@carlosrobert0](https://github.com/carlosrobert0)
- Telegram bot: [@paybot_colosseum_bot](https://t.me/paybot_colosseum_bot)
