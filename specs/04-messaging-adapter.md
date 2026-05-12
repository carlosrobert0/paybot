# 04 — Messaging Adapter

A interface `MessagingAdapter` é o **contrato channel-agnostic** entre os apps de bot e a lógica de negócio. Definição canônica em [packages/messaging/src/types.ts](../packages/messaging/src/types.ts).

## Por que existe

Sem essa abstração, `PaymentService` precisaria de `if (channel === "telegram") tg.sendMessage(...) else if (channel === "whatsapp") wa.sendMessage(...)` em todo lugar. A interface permite:

- Mesma lógica de negócio funcionar em N canais
- Adicionar Discord/SMS/Slack sem mexer em `core`
- Testar `core` com um adapter mock

## Tipos

### `Channel`
```ts
type Channel = "telegram" | "whatsapp";
```
Adicionar canal = adicionar literal aqui + check no DB schema (`channel_links.channel`, `payment_messages.channel`).

### `ChannelUser`
```ts
interface ChannelUser {
  channel: Channel;
  externalId: string;       // Telegram user_id ou WhatsApp phone
  displayName?: string;     // pra UX
  username?: string;
}
```
`externalId` é a chave de auth — a única coisa que `core` usa pra identificar o usuário.

### `IncomingMessage`
```ts
interface IncomingMessage {
  channel: Channel;
  chatId: string;            // chat_id Telegram, jid WhatsApp
  user: ChannelUser;
  text: string;
  command?: string;          // se começa com /
  args?: string[];           // ["500", "USDC", "@joao"]
  messageId: string;
  timestamp: Date;
}
```
O adapter é responsável por **normalizar** o evento da API nativa pra esse formato.

### `InlineButton`
```ts
interface InlineButton {
  label: string;
  payload: string;           // ≤ 64 bytes (limite Telegram)
}
```
PayBot usa payloads no formato `<action>:<actionId>` — ex: `approve:abc123`.

### `ButtonCallback`
```ts
interface ButtonCallback {
  channel: Channel;
  chatId: string;
  user: ChannelUser;
  payload: string;
  messageId: string;
  callbackQueryId?: string;  // só Telegram (pra answerCallbackQuery)
}
```

### `SendMessageOptions`
```ts
interface SendMessageOptions {
  chatId: string;
  text: string;
  buttons?: InlineButton[][]; // arrays externos = linhas
  parseMode?: "Markdown" | "HTML";
  replyToMessageId?: string;
}
```

### `SentMessage`
```ts
interface SentMessage {
  channel: Channel;
  chatId: string;
  messageId: string;
}
```
Retornado por `sendMessage` pra que o caller persista em `payment_messages` e edite depois.

### `MessagingHandlers`
```ts
interface MessagingHandlers {
  onMessage?: (msg: IncomingMessage) => Promise<void>;
  onCommand?: (msg: IncomingMessage) => Promise<void>;
  onButton?: (cb: ButtonCallback) => Promise<void>;
}
```

## A interface

```ts
interface MessagingAdapter {
  readonly channel: Channel;
  start(): Promise<void>;
  stop(): Promise<void>;
  sendMessage(opts: SendMessageOptions): Promise<SentMessage>;
  editMessage(opts: SendMessageOptions & { messageId: string }): Promise<void>;
  answerCallback?(callbackQueryId: string, text?: string): Promise<void>;
  setHandlers(handlers: MessagingHandlers): void;
}
```

### Contrato de cada método

#### `start()`
Inicializa a conexão com a API do canal. Telegram = long polling ou webhook. WhatsApp = registra com Evolution API. Idempotente (chamar duas vezes não quebra).

#### `stop()`
Encerra graciosamente. Chamado em `SIGINT` / `SIGTERM`.

#### `sendMessage(opts)`
Envia mensagem nova. Retorna `SentMessage` com `messageId` pra edição futura. Lança erro se falhar.

#### `editMessage(opts)`
Edita texto + botões de uma mensagem existente. Idempotente. Se a mensagem não existe (deletada), o adapter pode ignorar silenciosamente — `core` em `notifyOutcome` faz `try/catch` ao redor.

#### `answerCallback?(callbackQueryId, text?)`
**Opcional.** Telegram exige isso pra parar o "loading" do botão. WhatsApp não tem conceito — implementação é no-op.

#### `setHandlers(handlers)`
Registra os callbacks. Deve ser chamado **antes** de `start()`.

## Implementações

### `TelegramAdapter`
- Arquivo: [apps/bot-telegram/src/adapter.ts](../apps/bot-telegram/src/adapter.ts)
- Usa Telegraf v4
- `start()` faz `bot.launch()` (long polling) ou `bot.launch({ webhook: ... })` se `TELEGRAM_WEBHOOK_URL` setado
- Botões inline mapeiam direto pra `Markup.inlineKeyboard`
- `answerCallback` chama `ctx.answerCbQuery`

### `WhatsAppAdapter` (stub)
- Arquivo: [apps/bot-whatsapp/src/adapter.ts](../apps/bot-whatsapp/src/adapter.ts)
- HTTP client pra Evolution API
- Botões: WhatsApp **não tem inline buttons nativos** ⇒ fallback é texto numerado:
  ```
  💸 Nova proposta...

  1. ✅ Aprovar
  2. ❌ Rejeitar
  ```
  E parse do "1" / "2" da resposta. Implementação completa pós-hackathon.
- `answerCallback` é no-op

## Roteamento canal-agnostic

`PaymentService` recebe um mapa por DI:

```ts
const adapters: Record<Channel, MessagingAdapter | undefined> = {
  telegram: tg,
  whatsapp: undefined,  // ainda não rodando
};
```

Quando precisa notificar um signatário, ele:
1. Lê `channel_links` do member
2. Pra cada link, faz `adapters[link.channel]?.sendMessage(...)`
3. Se o adapter daquele canal não está rodando, ignora silenciosamente

Isso significa: se você roda só o Telegram, signatários linkados em WhatsApp simplesmente não são notificados. Não quebra.

## Como adicionar um novo canal

Estimativa: ~150 linhas, 1 dia de trabalho.

1. Adicionar literal a `Channel` em [packages/messaging/src/types.ts](../packages/messaging/src/types.ts)
2. Atualizar check constraint em `channel_links.channel` e `payment_messages.channel` no [schema.sql](../packages/db/src/schema.sql)
3. Criar `apps/bot-discord/` (ou onde for) com `class DiscordAdapter implements MessagingAdapter`
4. Criar `apps/bot-discord/src/index.ts` espelhando [apps/bot-telegram/src/index.ts](../apps/bot-telegram/src/index.ts) — wiring de services
5. Adicionar ao mapa de adapters
6. Documentar em [01-product.md](01-product.md) e atualizar `.env.example`

Limitações conhecidas:
- Botões inline: Discord ✓, Telegram ✓, WhatsApp ✗ (fallback texto), SMS ✗ (fallback texto + magic links)
- Edição de mensagem: Discord ✓, Telegram ✓, WhatsApp ~ (depende da API), SMS ✗
- Markdown: cada canal tem dialeto. `parseMode: "Markdown"` é hint — adapter pode degradar.
