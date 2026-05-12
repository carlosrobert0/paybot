/**
 * TelegramAdapter
 * ================
 * Implementa MessagingAdapter usando Telegraf.
 * Tradução: eventos Telegraf → eventos channel-agnostic.
 */

import { Telegraf, Markup } from "telegraf";
import type {
  MessagingAdapter,
  MessagingHandlers,
  SendMessageOptions,
  SentMessage,
  IncomingMessage,
  ButtonCallback,
  Channel,
} from "@paybot/messaging";

export class TelegramAdapter implements MessagingAdapter {
  readonly channel: Channel = "telegram";
  private bot: Telegraf;
  private handlers: MessagingHandlers = {};

  constructor(token: string) {
    this.bot = new Telegraf(token);
    this.wireEvents();
  }

  private wireEvents() {
    this.bot.on("text", async (ctx) => {
      if (!ctx.message?.text) return;
      const text = ctx.message.text;
      const isCommand = text.startsWith("/");
      const msg: IncomingMessage = {
        channel: "telegram",
        chatId: String(ctx.chat.id),
        user: {
          channel: "telegram",
          externalId: String(ctx.from?.id ?? ""),
          displayName: ctx.from?.first_name,
          username: ctx.from?.username,
        },
        text,
        command: isCommand ? text.slice(1).split(/\s+/)[0]?.toLowerCase() : undefined,
        args: isCommand ? text.split(/\s+/).slice(1) : undefined,
        messageId: String(ctx.message.message_id),
        timestamp: new Date(),
      };

      try {
        if (isCommand) {
          await this.handlers.onCommand?.(msg);
        } else {
          await this.handlers.onMessage?.(msg);
        }
      } catch (err) {
        console.error("[telegram] handler error:", err);
        await ctx.reply("⚠️ Algo deu errado. Tenta de novo.");
      }
    });

    this.bot.on("callback_query", async (ctx) => {
      const data = "data" in ctx.callbackQuery ? ctx.callbackQuery.data : undefined;
      if (!data) return;

      const cb: ButtonCallback = {
        channel: "telegram",
        chatId: String(ctx.callbackQuery.message?.chat.id ?? ""),
        user: {
          channel: "telegram",
          externalId: String(ctx.callbackQuery.from.id),
          displayName: ctx.callbackQuery.from.first_name,
          username: ctx.callbackQuery.from.username,
        },
        payload: data,
        messageId: String(ctx.callbackQuery.message?.message_id ?? ""),
        callbackQueryId: ctx.callbackQuery.id,
      };

      try {
        await this.handlers.onButton?.(cb);
      } catch (err) {
        console.error("[telegram] callback error:", err);
        await ctx.answerCbQuery("Algo deu errado").catch(() => {});
      }
    });
  }

  async start(): Promise<void> {
    // long polling no dev (sem precisar de webhook público)
    await this.bot.launch();
    console.log("[telegram] bot started (long polling)");
  }

  async stop(): Promise<void> {
    this.bot.stop();
  }

  setHandlers(handlers: MessagingHandlers): void {
    this.handlers = handlers;
  }

  async sendMessage(opts: SendMessageOptions): Promise<SentMessage> {
    const keyboard = opts.buttons
      ? Markup.inlineKeyboard(
          opts.buttons.map((row) =>
            row.map((b) => Markup.button.callback(b.label, b.payload)),
          ),
        )
      : undefined;

    // Usamos Markdown legacy (não V2) pra evitar escape de chars no MVP
    const parseMode = opts.parseMode === "HTML" ? "HTML" : opts.parseMode === "Markdown" ? "Markdown" : undefined;

    const sent = await this.bot.telegram.sendMessage(opts.chatId, opts.text, {
      parse_mode: parseMode,
      reply_parameters: opts.replyToMessageId
        ? { message_id: Number(opts.replyToMessageId) }
        : undefined,
      ...(keyboard ? { reply_markup: keyboard.reply_markup } : {}),
    } as never);

    return {
      channel: "telegram",
      chatId: opts.chatId,
      messageId: String(sent.message_id),
    };
  }

  async editMessage(opts: SendMessageOptions & { messageId: string }): Promise<void> {
    const keyboard = opts.buttons
      ? Markup.inlineKeyboard(
          opts.buttons.map((row) =>
            row.map((b) => Markup.button.callback(b.label, b.payload)),
          ),
        )
      : undefined;

    const parseMode = opts.parseMode === "HTML" ? "HTML" : opts.parseMode === "Markdown" ? "Markdown" : undefined;

    await this.bot.telegram.editMessageText(
      opts.chatId,
      Number(opts.messageId),
      undefined,
      opts.text,
      {
        parse_mode: parseMode,
        ...(keyboard ? { reply_markup: keyboard.reply_markup } : { reply_markup: undefined }),
      } as never,
    );
  }

  async answerCallback(callbackQueryId: string, text?: string): Promise<void> {
    await this.bot.telegram.answerCbQuery(callbackQueryId, text).catch(() => {});
  }
}
