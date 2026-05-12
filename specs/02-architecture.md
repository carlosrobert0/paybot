# 02 — Arquitetura

## Princípio de design

**Channel-agnostic core.** Toda a lógica de negócio em [packages/core/](../packages/core/) trabalha contra a interface `MessagingAdapter` (definida em [packages/messaging/](../packages/messaging/)), sem conhecer Telegram nem WhatsApp. Adicionar um novo canal (Discord, SMS, Slack) é implementar um adapter — toda a lógica funciona automaticamente.

```
┌─────────────────────────────────────────────────────────┐
│  apps/                                                   │
│  ┌─────────────────┐  ┌────────────────┐  ┌──────────┐  │
│  │ bot-telegram    │  │ bot-whatsapp   │  │ landing  │  │
│  │ (Telegraf)      │  │ (Evolution API)│  │ (Next)   │  │
│  └────────┬────────┘  └───────┬────────┘  └──────────┘  │
│           │ implements        │ implements              │
│           ▼                   ▼                         │
│  ┌─────────────────────────────────────────────────┐    │
│  │ packages/messaging — MessagingAdapter interface │    │
│  └─────────────────────────────────────────────────┘    │
│           ▲                                             │
│           │ uses                                        │
│  ┌─────────────────────────────────────────────────┐    │
│  │ packages/core                                   │    │
│  │  ├── PaymentService    propose flow             │    │
│  │  ├── ApprovalService   approve/reject + execute │    │
│  │  ├── LinkService       wallet ↔ chat linking    │    │
│  │  └── command-parser    /pay /link ...           │    │
│  └────────┬───────────────────────────────┬────────┘    │
│           │                               │             │
│           ▼                               ▼             │
│  ┌────────────────┐           ┌────────────────────┐   │
│  │ packages/db    │           │ packages/solana    │   │
│  │ (Supabase)     │           │ (Squads SDK + Pay) │   │
│  └────────────────┘           └────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                                       │
                                       ▼
                       ┌─────────────────────────┐
                       │ Solana RPC (devnet)     │
                       │ + Squads onchain program│
                       └─────────────────────────┘
```

## Layout do monorepo

Pnpm workspace, gerenciado por [pnpm-workspace.yaml](../pnpm-workspace.yaml).

```
paybot/
├── apps/
│   ├── bot-telegram/    Entrypoint Telegram (Telegraf + Express)
│   ├── bot-whatsapp/    Entrypoint WhatsApp (Evolution API) — stub
│   ├── landing/         Next.js 14 marketing page
│   └── n8n-workflows/   (vazio por enquanto)
├── packages/
│   ├── messaging/       Interface MessagingAdapter (sem deps de runtime)
│   ├── core/            Serviços de negócio + command parser + signature utils
│   ├── solana/          SquadsClient + Solana Pay deeplink builder
│   └── db/              Schema SQL + clients/repositories tipados
├── scripts/
│   └── bootstrap-dao.ts Cadastra DAO+members no DB a partir do multisig onchain
├── docs/                ARCHITECTURE, SETUP, SUBMISSION, DEMO_VIDEO_SCRIPT
└── specs/               Esta pasta — fonte de verdade do produto
```

## Pacotes

### `@paybot/messaging`
- **Arquivos**: [packages/messaging/src/types.ts](../packages/messaging/src/types.ts)
- **Exporta**: `MessagingAdapter`, `IncomingMessage`, `ButtonCallback`, `SendMessageOptions`, `Channel`
- **Sem deps de runtime** — só types
- **Detalhes**: [04-messaging-adapter.md](04-messaging-adapter.md)

### `@paybot/solana`
- **Arquivos**: [squads-client.ts](../packages/solana/src/squads-client.ts), [solana-pay.ts](../packages/solana/src/solana-pay.ts), [config.ts](../packages/solana/src/config.ts)
- **Deps**: `@sqds/multisig` v2.1.3, `@solana/web3.js` v1.95.x, `@solana/spl-token` v0.4.9
- **Exporta**: classe `SquadsClient`, `loadSolanaConfig()`, `buildSolanaPayLink()`
- **Detalhes**: [05-solana-integration.md](05-solana-integration.md)

### `@paybot/db`
- **Arquivos**: [schema.sql](../packages/db/src/schema.sql), client + repositórios tipados
- **Deps**: `@supabase/supabase-js`
- **Exporta**: `createDb()`, `daoRepo`, `memberRepo`, `channelLinkRepo`, `contactRepo`, `paymentRepo`, `paymentMessageRepo`, `pendingActionRepo`, `auditRepo` + types
- **Acesso**: service_role key apenas (RLS desabilitado por enquanto)
- **Detalhes**: [03-data-model.md](03-data-model.md)

### `@paybot/core`
- **Arquivos**:
  - [command-parser.ts](../packages/core/src/command-parser.ts) — string → `Intent`
  - [payment-service.ts](../packages/core/src/payment-service.ts) — propose flow
  - [approval-service.ts](../packages/core/src/approval-service.ts) — approve/reject + execute
  - [link-service.ts](../packages/core/src/link-service.ts) — link wallet ↔ chat
  - [signature.ts](../packages/core/src/signature.ts) — Ed25519 verify, nonce gen
- **Deps internas**: `@paybot/messaging`, `@paybot/solana`, `@paybot/db`
- **Não conhece** Telegram ou WhatsApp — recebe `MessagingAdapter[]` por DI
- **Detalhes**: [06-flows.md](06-flows.md)

## Apps

### `apps/bot-telegram`
- **Stack**: Telegraf v4 + Express v4
- **Arquivos**:
  - [adapter.ts](../apps/bot-telegram/src/adapter.ts) — `TelegramAdapter implements MessagingAdapter`
  - [server.ts](../apps/bot-telegram/src/server.ts) — Express com endpoints Solana Pay + página de linking
  - [index.ts](../apps/bot-telegram/src/index.ts) — entrypoint que faz wiring completo
- **Roda em** `:3000` (HTTP) + Telegram long-polling

### `apps/bot-whatsapp`
- **Stack**: Evolution API client (HTTP)
- **Estado**: interface implementada, parsing de webhook stubbed, fallback de botões pra texto numerado
- **Pronto pra**: implementação completa pós-hackathon

### `apps/landing`
- **Stack**: Next.js 14 com App Router
- **Estado**: hero + how-it-works + CTA — visual em vibes Solana

## Dependências entre pacotes

```
bot-telegram ──┐
               ├─→ messaging
bot-whatsapp ──┘   ↑
                   │ depends on
core ──────────────┤
   ├──→ db         │
   └──→ solana     │
                   │
landing            │ (independent)
```

Regras:
- `messaging` não depende de ninguém (folha)
- `core` depende só dos pacotes do paybot
- Apps fazem o wiring final via DI (passam adapters, db, squads)

## Variáveis de ambiente

Lista completa em [.env.example](../.env.example). Resumo agrupado:

| Grupo | Variáveis | Onde usado |
|---|---|---|
| Solana | `SOLANA_RPC_URL`, `FEE_PAYER_SECRET_KEY`, `DEMO_MULTISIG_PDA`, `USDC_MINT_DEVNET` | `loadSolanaConfig()` |
| Helius (opcional) | `HELIUS_API_KEY`, `HELIUS_WEBHOOK_SECRET` | webhooks de account change (fase 2) |
| Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | `createDb()` |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_URL` | `TelegramAdapter` |
| WhatsApp | `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE_NAME` | `WhatsAppAdapter` |
| App | `NODE_ENV`, `LOG_LEVEL`, `APP_BASE_URL`, `PORT` | server + deeplinks |

`APP_BASE_URL` precisa ser uma URL pública (ngrok no dev) pra Phantom mobile abrir os deeplinks.

## Fluxo de dados em alto nível

Detalhamento por fluxo em [06-flows.md](06-flows.md). Aqui o resumo:

1. **Inbound mensagem** → adapter normaliza pra `IncomingMessage` → handler chama `parseCommand` → roteia pro service correto
2. **Outbound mensagem** → service chama `adapter.sendMessage()` → adapter traduz pra API do canal
3. **Solana write** → service constrói instructions via `SquadsClient` → fee-payer assina e envia → confirma no RPC
4. **Solana sign do usuário** → service constrói tx serializada → server expõe via `/api/sign/...` → Phantom mobile assina e broadcasta
5. **Detecção de mudança onchain** → polling via `SquadsClient.getProposal()` (webhook Helius é roadmap)

## Decisões arquiteturais que não são óbvias

- **Bot é membro do multisig** com permissão dupla: Proposer-only + Executor-only. Não pode votar sozinho. Justificativa: subsidia rent (UX) e permite auto-execute, mas matematicamente não pode mover fundos sem aprovação dos signatários humanos.
- **Self-custody preservada via Solana Pay deeplinks**, não por o usuário enviar chave privada. Spec: https://docs.solanapay.com/spec
- **`pending_actions` table** é um cache de curta duração (15 min TTL) pra associar `actionId` curto da URL → tx serializada + member, sem expor PII na URL.
- **Status do pagamento é mirror, não fonte**. A verdade é onchain (Squads proposal account). O DB é cache + audit trail. Em qualquer divergência, onchain ganha.
