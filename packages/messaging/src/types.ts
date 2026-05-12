/**
 * MessagingAdapter — abstração channel-agnostic
 * ===============================================
 * Tanto Telegram quanto WhatsApp implementam essa interface.
 * Toda lógica de negócio (em @paybot/core) trabalha com isso, não com
 * APIs específicas de cada canal.
 *
 * Para adicionar um novo canal (ex: Discord, SMS):
 *   1. Crie uma classe que implementa MessagingAdapter
 *   2. Implemente os métodos send*, on*, etc
 *   3. Pronto — toda a lógica de negócio funciona automaticamente
 */

export type Channel = "telegram" | "whatsapp";

/**
 * ID universal de usuário no canal de mensagens.
 * Ex: { channel: "telegram", externalId: "123456789" }
 *     { channel: "whatsapp", externalId: "+5511999999999" }
 */
export interface ChannelUser {
  channel: Channel;
  externalId: string;
  /** Display name pra UX (não é confiável para auth) */
  displayName?: string;
  username?: string;
}

/**
 * Mensagem inbound — o que o usuário mandou pro bot
 */
export interface IncomingMessage {
  channel: Channel;
  /** ID da conversa (chat_id no Telegram, jid no WhatsApp) */
  chatId: string;
  user: ChannelUser;
  /** Texto puro da mensagem */
  text: string;
  /** Comando se a mensagem começa com / (ex: "pay", "start") */
  command?: string;
  /** Argumentos do comando: "/pay 500 USDC @joao" → ["500", "USDC", "@joao"] */
  args?: string[];
  /** Pra responder com replyTo */
  messageId: string;
  /** Timestamp do recebimento */
  timestamp: Date;
}

/**
 * Botão inline pra resposta interativa
 */
export interface InlineButton {
  /** Texto exibido */
  label: string;
  /**
   * Callback data (Telegram) ou texto da resposta (WhatsApp).
   * Mantenha curto: Telegram limita 64 bytes.
   */
  payload: string;
}

/**
 * Callback de botão clicado
 */
export interface ButtonCallback {
  channel: Channel;
  chatId: string;
  user: ChannelUser;
  /** O `payload` do InlineButton clicado */
  payload: string;
  /** Pra editar a mensagem original ou enviar resposta */
  messageId: string;
  /** Para `answerCallbackQuery` no Telegram */
  callbackQueryId?: string;
}

export interface SendMessageOptions {
  chatId: string;
  text: string;
  /** Botões em linhas (cada array interno = uma linha) */
  buttons?: InlineButton[][];
  /** Markdown / HTML */
  parseMode?: "Markdown" | "HTML";
  /** Responder a uma mensagem específica */
  replyToMessageId?: string;
}

/**
 * Resultado do envio — pra editar/deletar depois
 */
export interface SentMessage {
  channel: Channel;
  chatId: string;
  messageId: string;
}

/**
 * Handlers que o bot registra
 */
export interface MessagingHandlers {
  onMessage?: (msg: IncomingMessage) => Promise<void>;
  onCommand?: (msg: IncomingMessage) => Promise<void>;
  onButton?: (cb: ButtonCallback) => Promise<void>;
}

/**
 * Contrato que cada bot adapter implementa
 */
export interface MessagingAdapter {
  readonly channel: Channel;

  /** Inicializa conexão com a API do canal (webhook ou long polling) */
  start(): Promise<void>;

  /** Para o bot graciosamente */
  stop(): Promise<void>;

  /** Envia mensagem nova */
  sendMessage(opts: SendMessageOptions): Promise<SentMessage>;

  /** Edita mensagem existente (texto + botões) */
  editMessage(opts: SendMessageOptions & { messageId: string }): Promise<void>;

  /** Confirma callback de botão (UX rápida no Telegram) */
  answerCallback?(callbackQueryId: string, text?: string): Promise<void>;

  /** Registra handlers de eventos */
  setHandlers(handlers: MessagingHandlers): void;
}
