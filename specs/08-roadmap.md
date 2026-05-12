# 08 — Roadmap

## Estado atual (data: 2026-05-08)

Submissão hackathon Solana Frontier (Colosseum) — deadline 11/05/2026.

### ✅ Implementado e testável

| Área | Item | Arquivo |
|---|---|---|
| Core | Command parser (`/pay`, `/link`, `/help`, `/start`) | [command-parser.ts](../packages/core/src/command-parser.ts) |
| Core | PaymentService.propose (full flow) | [payment-service.ts](../packages/core/src/payment-service.ts) |
| Core | ApprovalService (handleButton, onSignatureReceived, tryExecute, notifyOutcome) | [approval-service.ts](../packages/core/src/approval-service.ts) |
| Core | LinkService (startLink, confirmLink) | [link-service.ts](../packages/core/src/link-service.ts) |
| Core | Ed25519 signature verification + nonce generation | [signature.ts](../packages/core/src/signature.ts) |
| Solana | SquadsClient (getMultisig, propose, buildApprove/Reject, execute, getProposal) | [squads-client.ts](../packages/solana/src/squads-client.ts) |
| Solana | Solana Pay deeplink builder | [solana-pay.ts](../packages/solana/src/solana-pay.ts) |
| Solana | USDC TransferChecked instruction builder | [squads-client.ts](../packages/solana/src/squads-client.ts) |
| DB | Schema completo, multi-tenant | [schema.sql](../packages/db/src/schema.sql) |
| DB | Repositórios tipados | [packages/db/src/](../packages/db/src/) |
| Messaging | Interface MessagingAdapter | [types.ts](../packages/messaging/src/types.ts) |
| App | TelegramAdapter (Telegraf) — full implementation | [adapter.ts](../apps/bot-telegram/src/adapter.ts) |
| App | Express server com endpoints `/api/sign/*`, `/api/link/*` | [server.ts](../apps/bot-telegram/src/server.ts) |
| App | Telegram bot entrypoint com wiring completo | [index.ts](../apps/bot-telegram/src/index.ts) |
| App | Landing page Next.js 14 | [apps/landing/](../apps/landing/) |
| Tooling | Bootstrap script (cadastra DAO+members do onchain) | [bootstrap-dao.ts](../scripts/bootstrap-dao.ts) |
| Tooling | Test:devnet script (smoke test do Squads SDK) | [packages/solana/test:devnet](../packages/solana/) |
| Docs | README, ARCHITECTURE, SETUP, SUBMISSION, DEMO_VIDEO_SCRIPT | [docs/](../docs/) |

### 🟡 Stubs ou parcial

| Item | Estado | Falta |
|---|---|---|
| `/balance` | Mostra wallet, não saldo | Ler USDC do vault ATA via `getTokenAccountBalance` |
| `/contacts` | Stub no parser | Listar contatos da DAO + UX de adicionar |
| `/addcontact` | Parsing OK | Persistir em `contacts` table, validar pubkey |
| WhatsAppAdapter | Interface OK | Implementação Evolution API: webhook parsing, button-to-text fallback, deploy |
| Helius webhooks | Polling funciona | Trocar por webhook subscriptions pra latência menor |
| Página de linking HTML | Esqueleto no server | UX polida, suporte mobile/desktop dual |

### ❌ Não implementado (post-hackathon)

| Categoria | Item |
|---|---|
| **Suporte mainnet** | Hardcode atual é devnet. Trocar `USDC_MINT_DEVNET` por mainnet, RPC, validar fee-payer com saldo real |
| **Multi-token** | Só USDC. Adicionar SOL transfer + qualquer SPL via mint info onchain (decimais variáveis) |
| **Spending limits** | "Max $1k/dia sem precisar de aprovação". Atualmente toda tx exige threshold |
| **Time-locked / recurring** | "Pagar João todo dia 1º". Cron interno + criar proposta automática |
| **Batch payments** | `/payroll` que junta 10 pagamentos em 1 proposta (Squads suporta múltiplas instructions) |
| **Web dashboard** | Hoje só bot. Dashboard pra histórico, contatos, settings |
| **Discord adapter** | ~150 LOC. Espelhar TelegramAdapter, usar discord.js |
| **SMS adapter** | Pra contextos sem smartphone. Twilio + magic links em vez de buttons |
| **Self-host Docker Compose** | Permitir DAOs rodarem o próprio bot. `docker-compose.yml` + `Dockerfile` por app |
| **Rate limiting** | Por user e por DAO em `/pay`. Redis ou postgres advisory locks |
| **Spending policies** | Whitelist de destinos, limites por contato, etc. |
| **Migration system** | Hoje schema.sql é one-shot. Adicionar Drizzle ou Supabase migrations |
| **Observabilidade** | Hoje só `console.log`. Adicionar Pino + Sentry + métricas (Prometheus?) |
| **Testes automatizados** | Hoje só smoke test devnet manual. Adicionar unit (vitest) + integration (testcontainers) |

## Cronograma do que falta no MVP até 11/05

| Dia | Foco |
|---|---|
| Hoje (08/05) | Setup completo do `.env`, Supabase rodando schema, fee-payer fundado, primeiro `pnpm test:squads` ✅ |
| 09/05 | Telegram bot rodando, `/start` `/help` `/link` ponta a ponta com 1 user |
| 10/05 | Fluxo completo: `/pay` → notificação → aprovação Phantom mobile → execute → comprovante. Testar com 2 contas Phantom em multisig 2-de-2 |
| 11/05 manhã | Polish: deploy do bot (Railway), landing (Vercel), gravar demo video |
| 11/05 tarde | Submissão Colosseum (main + public goods tracks) |

## Decisões adiadas (intencionalmente)

Pra cabe no escopo do hackathon, abrimos mão de:

1. **Mainnet** — devnet é suficiente pra demonstrar a tese. Migrar é trivial post-MVP.
2. **WhatsApp completo** — interface implementada mas não testada. Telegram cobre o demo.
3. **Multi-tenancy elegante** — schema suporta, mas UX assume 1 DAO. Onboarding programático via `bootstrap-dao.ts`.
4. **Próprios smart contracts** — Squads v4 já é battle-tested. Zero Rust, zero risco de auditoria.
5. **Login/auth próprio** — Telegram user ID + assinatura Phantom = auth suficiente.

## Tese pós-hackathon

Se PayBot vence ou entra no acelerador, rota é:

### Fase 1 — Mainnet + DAOs reais (mês 1-2)
- Migrar pra mainnet
- Onboardar 5-10 DAOs piloto (via SuperteamBR e Solana DAOs LATAM)
- Helius webhooks pra latência sub-10s
- Saldo USDC do vault no `/balance`
- Spending limits básicos

### Fase 2 — Multi-canal + multi-token (mês 3-4)
- WhatsApp completo (Evolution API ou WhatsApp Cloud API)
- SOL + qualquer SPL token
- Discord adapter
- Recurring payments (`/schedule pay 500 to @joao on 1st of each month`)

### Fase 3 — Plataforma (mês 5-6)
- Web dashboard (Next.js + Supabase Auth pros multisig members)
- Self-host Docker Compose
- API pública pra integrações (Zapier, n8n nodes oficiais)
- Modelo de receita: opcional (sponsorship de fees é grátis até X TPS, depois cobra)

### Modelo de negócio possível
- **Free tier**: até N pagamentos/mês por DAO, sponsorship de fees subsidiada
- **Pro tier**: pagamentos ilimitados, recurring, spending policies, suporte
- **Enterprise**: self-hosted, SLA, custom adapters

Receita é cosmética nos primeiros 12 meses — foco é distribuição. Hackathon = tração inicial via público Solana.

## Métricas de sucesso

| Marco | Métrica |
|---|---|
| Hackathon submetido | ✅ Vídeo + repo + landing live até 11/05 23:59 PDT |
| Top 21 (prêmio $10k+) | Avaliação dos juízes Colosseum |
| Acelerador | 10+ startups aceitas em 1500+ → < 1% chance, mas possível |
| 30 dias pós-hackathon | 5 DAOs reais usando mensalmente |
| 90 dias | $100k+ em volume mensal de pagamentos |
| 180 dias | Ronda pre-seed se métricas batem |

## Onde guardar ideias novas

Ideia que não cabe no MVP mas é boa: comentário `// TODO: post-hackathon — <descrição>` no código + linha em [08-roadmap.md](08-roadmap.md) na seção apropriada.

Não criar GitHub issues durante o hackathon — quebra fluxo. Pós-submissão, abrir issues do roadmap acima e priorizar com base em feedback dos juízes/users.
