/**
 * WhatsAppAdapter (Evolution API)
 * ================================
 * Stub — pronto pra você plugar quando quiser ativar WhatsApp.
 *
 * Evolution API expõe REST + webhooks pro WhatsApp não-oficial.
 * Você já mexeu nisso (memória do projeto), então deve fluir.
 *
 * Fluxo:
 *   - Envio: POST /message/sendText/{instance}
 *   - Botões: WhatsApp não tem inline buttons como Telegram, mas a
 *     Evolution API suporta List Messages e Button Messages (versões
 *     pagas do WA Business API). MVP: usar texto numerado e parsear
 *     respostas tipo "1" / "2".
 *   - Inbound: webhook configurado no Evolution → POST no nosso server
 *     com { event: "messages.upsert", data: {...} }
 *
 * Essa classe ainda não roda ponta a ponta — TODOs marcados.
 * O importante: a INTERFACE é a mesma, então quando você implementar,
 * tudo o resto funciona sem mudança.
 */

import axios, { type AxiosInstance } from "axios";
import type {
  MessagingAdapter,
  MessagingHandlers,
  SendMessageOptions,
  SentMessage,
  Channel,
  IncomingMessage,
  ButtonCallback,
} from "@paybot/messaging";

export interface WhatsAppAdapterConfig {
  apiUrl: string;
  apiKey: string;
  instanceName: string;
}

export class WhatsAppAdapter implements MessagingAdapter {
  readonly channel: Channel = "whatsapp";
  private http: AxiosInstance;
  private handlers: MessagingHandlers = {};

  constructor(private readonly cfg: WhatsAppAdapterConfig) {
    this.http = axios.create({
      baseURL: cfg.apiUrl,
      headers: { apikey: cfg.apiKey },
      timeout: 15000,
    });
  }

  async start(): Promise<void> {
    // TODO: validar instância está conectada (GET /instance/connectionState/{instance})
    // TODO: configurar webhook no Evolution API apontando pro nosso /webhook/whatsapp
    console.log("[whatsapp] adapter ready (Evolution API)");
  }

  async stop(): Promise<void> {
    /* nothing to do */
  }

  setHandlers(handlers: MessagingHandlers): void {
    this.handlers = handlers;
  }

  async sendMessage(opts: SendMessageOptions): Promise<SentMessage> {
    // MVP fallback: serializa botões como texto numerado.
    let text = opts.text;
    if (opts.buttons && opts.buttons.length > 0) {
      const flat = opts.buttons.flat();
      text +=
        "\n\n" +
        flat.map((b, i) => `${i + 1}. ${b.label}`).join("\n") +
        "\n\n_Responda com o número da opção._";
    }

    const r = await this.http.post(`/message/sendText/${this.cfg.instanceName}`, {
      number: opts.chatId,
      text,
    });

    return {
      channel: "whatsapp",
      chatId: opts.chatId,
      messageId: String(r.data?.key?.id ?? Date.now()),
    };
  }

  async editMessage(_opts: SendMessageOptions & { messageId: string }): Promise<void> {
    // WhatsApp não permite editar mensagens via API.
    // Fallback: enviar nova mensagem com a atualização.
    await this.sendMessage(_opts);
  }

  /**
   * Chamado pelo webhook do Evolution. Faça com que seu Express receba
   * POST /webhook/whatsapp e chame este método com o body.
   */
  async handleWebhook(body: unknown): Promise<void> {
    // TODO: parsear o body do Evolution. Estrutura típica:
    // { event: "messages.upsert", data: { key: { remoteJid, id }, message: { conversation: "texto" }, pushName } }
    const evt = body as {
      event?: string;
      data?: {
        key?: { remoteJid?: string; id?: string };
        message?: { conversation?: string };
        pushName?: string;
      };
    };
    if (evt.event !== "messages.upsert") return;
    const text = evt.data?.message?.conversation;
    const remoteJid = evt.data?.key?.remoteJid;
    if (!text || !remoteJid) return;

    // Detectar respostas de botão numeradas ("1", "2") seria feito aqui.
    // Por ora, trata tudo como mensagem normal.

    const isCommand = text.trim().startsWith("/");
    const msg: IncomingMessage = {
      channel: "whatsapp",
      chatId: remoteJid,
      user: {
        channel: "whatsapp",
        externalId: remoteJid,
        displayName: evt.data?.pushName,
      },
      text,
      command: isCommand ? text.slice(1).split(/\s+/)[0]?.toLowerCase() : undefined,
      args: isCommand ? text.split(/\s+/).slice(1) : undefined,
      messageId: evt.data?.key?.id ?? String(Date.now()),
      timestamp: new Date(),
    };

    if (isCommand) await this.handlers.onCommand?.(msg);
    else await this.handlers.onMessage?.(msg);
  }
}
