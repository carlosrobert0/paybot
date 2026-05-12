/**
 * ApprovalService
 * ================
 * Handles the click on "Aprovar" / "Rejeitar" buttons.
 * Generates a Solana Pay deeplink that opens Phantom mobile with the
 * pre-built tx, ready for the member to sign.
 */

import type { MessagingAdapter, ButtonCallback, Channel } from "@paybot/messaging";
import { PublicKey } from "@solana/web3.js";
import {
  pendingActionRepo,
  paymentRepo,
  channelLinkRepo,
  daoRepo,
  auditRepo,
  type Db,
} from "@paybot/db";
import { SquadsClient, buildSolanaPayLink } from "@paybot/solana";

export interface ApprovalServiceDeps {
  db: Db;
  squads: SquadsClient;
  appBaseUrl: string;
  adapters: Record<Channel, MessagingAdapter | undefined>;
}

export class ApprovalService {
  constructor(private readonly deps: ApprovalServiceDeps) {}

  /**
   * Trata click em botão. Payload format: "approve:<actionId>" ou "reject:<actionId>"
   */
  async handleButton(cb: ButtonCallback): Promise<void> {
    const { db } = this.deps;
    const [action, actionId] = cb.payload.split(":");
    if (!actionId || (action !== "approve" && action !== "reject")) {
      return;
    }

    const pending = await pendingActionRepo.findByActionId(db, actionId);
    if (!pending || pending.consumed_at || new Date(pending.expires_at) < new Date()) {
      await this.adapter(cb.channel)?.answerCallback?.(
        cb.callbackQueryId ?? "",
        "This action expired or was already used.",
      );
      return;
    }

    if (!pending.payment_id || !pending.member_id) {
      return;
    }

    // Verificar se o member que clicou é mesmo o destinatário do botão
    const link = await channelLinkRepo.findByExternalId(db, cb.channel, cb.user.externalId);
    if (!link || link.member_id !== pending.member_id) {
      await this.adapter(cb.channel)?.answerCallback?.(
        cb.callbackQueryId ?? "",
        "This button isn't for you.",
      );
      return;
    }

    // Buscar payment + DAO
    const { data: payment } = await db
      .from("payments")
      .select("*")
      .eq("id", pending.payment_id)
      .single();
    if (!payment) return;

    const { data: dao } = await db
      .from("daos")
      .select("*")
      .eq("id", payment.dao_id)
      .single();
    if (!dao) return;

    // Construir tx de approve/reject
    const multisigPda = new PublicKey(dao.multisig_pda);
    const transactionIndex = BigInt(payment.transaction_index);
    const memberPubkey = new PublicKey(link.member.pubkey);

    const built =
      action === "approve"
        ? await this.deps.squads.buildApproveTx({
            multisigPda,
            transactionIndex,
            member: memberPubkey,
          })
        : await this.deps.squads.buildRejectTx({
            multisigPda,
            transactionIndex,
            member: memberPubkey,
          });

    // Salvar tx serializada na pending_action pra o endpoint /api/sign servir
    await pendingActionRepo.setSerializedTx(db, pending.id, built.serializedTx);

    // Gerar deeplink Solana Pay
    const link_url = buildSolanaPayLink({
      appBaseUrl: this.deps.appBaseUrl,
      actionId: pending.action_id,
      actionType: action,
    });

    // Resposta inline com link "abrir Phantom"
    const adapter = this.adapter(cb.channel);
    if (adapter) {
      await adapter.answerCallback?.(cb.callbackQueryId ?? "", "Opening Phantom...");

      await adapter.sendMessage({
        chatId: cb.chatId,
        text: [
          `📱 Open on your phone to ${action === "approve" ? "approve" : "reject"}:`,
          `[Sign with Phantom](${link_url})`,
          ``,
          `_Self-custody: you sign, we never touch your key._`,
        ].join("\n"),
        parseMode: "Markdown",
        replyToMessageId: cb.messageId,
      });
    }

    await auditRepo.log(db, {
      daoId: dao.id,
      memberId: link.member.id,
      action: `payment.${action}.requested`,
      details: { paymentId: payment.id, actionId: pending.action_id },
    });
  }

  /**
   * Chamado pelo endpoint HTTP quando Phantom faz GET na URL do deeplink.
   * Retorna a tx serializada pro wallet assinar.
   */
  async getSerializedTxForSigning(actionId: string): Promise<string | null> {
    const pending = await pendingActionRepo.findByActionId(this.deps.db, actionId);
    if (!pending || pending.consumed_at) return null;
    if (new Date(pending.expires_at) < new Date()) return null;
    return pending.serialized_tx;
  }

  /**
   * Chamado quando recebemos confirmação do broadcast (webhook ou polling).
   * Marca a action como consumida e dispara checkAndExecute do payment.
   */
  async onSignatureReceived(actionId: string, signature: string): Promise<void> {
    const { db } = this.deps;
    const pending = await pendingActionRepo.findByActionId(db, actionId);
    if (!pending) return;
    await pendingActionRepo.markConsumed(db, pending.id, signature);
    if (!pending.payment_id) return;
    await this.checkAndExecute(pending.payment_id);
  }

  /**
   * Faz reconciliação onchain → DB de UM payment. Lê o status efetivo do
   * proposal e atualiza/executa/notifica conforme.
   *
   * Idempotente: chamar várias vezes em payment já executado é no-op.
   */
  async checkAndExecute(paymentId: string): Promise<void> {
    const { db, squads } = this.deps;
    const { data: payment } = await db
      .from("payments")
      .select("*, dao:daos(*)")
      .eq("id", paymentId)
      .single();
    if (!payment) return;
    if (payment.status === "executed" || payment.status === "rejected" || payment.status === "cancelled" || payment.status === "failed") {
      return; // estado terminal
    }

    const multisigPda = new PublicKey(payment.dao.multisig_pda);
    const transactionIndex = BigInt(payment.transaction_index);
    const proposal = await squads.getProposal(multisigPda, transactionIndex);

    if (proposal.status === "Approved") {
      // marca approved + executa (idempotente: tryExecute checa estado)
      if (payment.status !== "approved") {
        await paymentRepo.updateStatus(db, payment.id, "approved");
      }
      await this.tryExecute(payment.id);
    } else if (proposal.status === "Rejected") {
      await paymentRepo.updateStatus(db, payment.id, "rejected");
      await this.notifyOutcome(payment.id, "rejected");
    } else if (proposal.status === "Cancelled") {
      await paymentRepo.updateStatus(db, payment.id, "cancelled");
    } else if (proposal.status === "Executed" && payment.status !== "executed") {
      // edge case: foi executada externamente
      await paymentRepo.updateStatus(db, payment.id, "executed");
      await this.notifyOutcome(payment.id, "executed");
    }
    // Active ou Draft: nada a fazer ainda
  }

  /**
   * Loop de polling — chamado periodicamente (ex: setInterval 5s) pelo entrypoint.
   * Itera sobre payments em estado não-terminal e tenta avançar cada um.
   */
  async pollAll(): Promise<void> {
    const { db } = this.deps;
    const { data: pending, error } = await db
      .from("payments")
      .select("id")
      .in("status", ["pending", "approved"]);
    if (error) {
      console.error("[poll] query error:", error);
      return;
    }
    for (const p of pending ?? []) {
      try {
        await this.checkAndExecute(p.id);
      } catch (err) {
        console.error("[poll] payment", p.id, err instanceof Error ? err.message : err);
      }
    }
  }

  /**
   * Tenta executar a tx. Bot é membro com permissão Executor.
   */
  private async tryExecute(paymentId: string): Promise<void> {
    const { db, squads } = this.deps;
    const { data: payment } = await db
      .from("payments")
      .select("*, dao:daos(*)")
      .eq("id", paymentId)
      .single();
    if (!payment || payment.status !== "approved") return;

    try {
      const sig = await squads.executeProposal({
        multisigPda: new PublicKey(payment.dao.multisig_pda),
        transactionIndex: BigInt(payment.transaction_index),
      });
      await paymentRepo.updateStatus(db, payment.id, "executed", { execution_signature: sig });
      await this.notifyOutcome(payment.id, "executed", sig);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await paymentRepo.updateStatus(db, payment.id, "failed");
      await auditRepo.log(db, {
        daoId: payment.dao_id,
        action: "payment.execution_failed",
        details: { paymentId: payment.id, error: msg },
      });
    }
  }

  private async notifyOutcome(
    paymentId: string,
    outcome: "executed" | "rejected",
    signature?: string,
  ): Promise<void> {
    const { db } = this.deps;
    const { data: messages } = await db
      .from("payment_messages")
      .select("*")
      .eq("payment_id", paymentId);
    if (!messages) return;

    const txLine = signature
      ? `\n🔗 [View on-chain](https://explorer.solana.com/tx/${signature}?cluster=devnet)`
      : "";
    const text =
      outcome === "executed"
        ? `✅ *Payment executed!*${txLine}`
        : `❌ *Proposal rejected.*`;

    for (const m of messages) {
      const adapter = this.adapter(m.channel as Channel);
      if (!adapter) continue;
      try {
        await adapter.editMessage({
          chatId: m.chat_id,
          messageId: m.message_id,
          text,
          parseMode: "Markdown",
        });
      } catch {
        // mensagem pode ter sido deletada — ignore
      }
    }
  }

  private adapter(channel: Channel): MessagingAdapter | undefined {
    return this.deps.adapters[channel];
  }
}

