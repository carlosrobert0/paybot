/**
 * PaymentService
 * ===============
 * Lógica de negócio channel-agnostic. Recebe um Intent + contexto do canal
 * e orquestra:
 *   1. Resolver destinatário (nickname → pubkey via contacts)
 *   2. Criar proposal onchain (Squads)
 *   3. Persistir Payment no DB
 *   4. Mandar mensagem com botões pra cada signatário (via MessagingAdapter)
 *
 * Não conhece Telegram nem WhatsApp — só recebe MessagingAdapter[].
 */

import { PublicKey } from "@solana/web3.js";
import type { MessagingAdapter, Channel } from "@paybot/messaging";
import type { Db, Dao } from "@paybot/db";
import {
  daoRepo,
  memberRepo,
  channelLinkRepo,
  contactRepo,
  paymentRepo,
  paymentMessageRepo,
  pendingActionRepo,
  auditRepo,
} from "@paybot/db";
import { SquadsClient } from "@paybot/solana";
import type { Intent } from "./command-parser.js";

export interface PaymentServiceDeps {
  db: Db;
  squads: SquadsClient;
  usdcMint: PublicKey;
  appBaseUrl: string;
  /** map de canal → adapter (registra os bots ativos) */
  adapters: Record<Channel, MessagingAdapter | undefined>;
}

export interface ProposeContext {
  channel: Channel;
  externalUserId: string;
  chatId: string;
  messageId: string;
}

export class PaymentService {
  constructor(private readonly deps: PaymentServiceDeps) {}

  /**
   * Fluxo completo de proposta de pagamento.
   */
  async propose(
    intent: Extract<Intent, { kind: "pay" }>,
    ctx: ProposeContext,
  ): Promise<
    | { ok: true; paymentId: string; proposalPda: string }
    | { ok: false; error: string }
  > {
    const { db, squads, usdcMint } = this.deps;

    // 1. Quem está propondo? Precisa estar linkado a um member de uma DAO
    const link = await channelLinkRepo.findByExternalId(db, ctx.channel, ctx.externalUserId);
    if (!link) {
      return {
        ok: false,
        error: "You haven't linked a wallet yet. Use /link first.",
      };
    }

    const member = link.member;
    const dao = await this.getDaoOrFail(member.dao_id);
    if (!dao) {
      return { ok: false, error: "DAO not found (inconsistent state)." };
    }

    // 2. Resolver destinatário
    let destPubkey: string;
    let destLabel: string | null = null;
    if (intent.destination.type === "pubkey") {
      destPubkey = intent.destination.value;
    } else {
      const contact = await contactRepo.findByNickname(db, dao.id, intent.destination.value);
      if (!contact) {
        return {
          ok: false,
          error: `Contact @${intent.destination.value} not found. Add it with /addcontact <nick> <pubkey>.`,
        };
      }
      destPubkey = contact.pubkey;
      destLabel = contact.nickname;
    }

    // 3. Token check
    if (intent.token !== "USDC") {
      return { ok: false, error: "MVP supports USDC only. SOL coming next." };
    }

    // 4. Construir tx onchain
    const multisigPda = new PublicKey(dao.multisig_pda);
    const vaultPda = new PublicKey(dao.vault_pda);
    const ms = await squads.getMultisig(multisigPda);
    const transactionIndex = ms.transactionIndex + 1n;

    const ix = squads.buildUsdcTransferIx({
      vaultPda,
      destination: new PublicKey(destPubkey),
      usdcMint,
      amount: intent.amount,
    });

    let proposeResult;
    try {
      proposeResult = await squads.proposePayment({
        multisigPda,
        vaultPda,
        paymentIx: ix,
        creator: squads.feePayerPubkey, // bot é member Proposer-only
        transactionIndex,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Failed to create on-chain proposal: ${msg}` };
    }

    // 5. Persistir Payment
    const payment = await paymentRepo.create(db, {
      dao_id: dao.id,
      proposed_by_member_id: member.id,
      destination_pubkey: destPubkey,
      destination_label: destLabel,
      amount: intent.amount,
      token_mint: usdcMint.toBase58(),
      memo: intent.memo ?? null,
      transaction_index: transactionIndex.toString(),
      transaction_pda: proposeResult.transactionPda.toBase58(),
      proposal_pda: proposeResult.proposalPda.toBase58(),
      status: "pending",
      execution_signature: null,
      source_channel: ctx.channel,
      source_chat_id: ctx.chatId,
      source_message_id: ctx.messageId,
    });

    await auditRepo.log(db, {
      daoId: dao.id,
      memberId: member.id,
      action: "payment.proposed",
      details: { paymentId: payment.id, amount: intent.amount, destination: destPubkey },
    });

    // 6. Notificar todos os signatários (inclusive o próprio proposer —
    // em Squads, propor não conta como votar)
    await this.notifySigners(payment.id, dao);

    return { ok: true, paymentId: payment.id, proposalPda: payment.proposal_pda };
  }

  /**
   * Manda mensagem com botões "Aprovar / Rejeitar" pra cada member com
   * channel_link, INCLUINDO o proposer (porque em Squads o proposer ainda
   * precisa votar separadamente — proposalCreate não conta como aprovação).
   * Members sem permissão de Voter (ex: o fee-payer do bot) são naturalmente
   * filtrados porque não têm channel_link associado.
   */
  private async notifySigners(paymentId: string, dao: Dao): Promise<void> {
    const { db } = this.deps;
    const members = await memberRepo.listByDao(db, dao.id);

    for (const m of members) {
      // Buscar channel_links do member
      const { data: links } = await db
        .from("channel_links")
        .select("*")
        .eq("member_id", m.id);

      for (const link of links ?? []) {
        const adapter = this.deps.adapters[link.channel as Channel];
        if (!adapter) continue;

        const text = await this.formatProposalMessage(paymentId);

        // Cria pending_actions pra approve/reject
        const approveAction = await pendingActionRepo.create(db, {
          action_type: "approve",
          payment_id: paymentId,
          member_id: m.id,
        });
        const rejectAction = await pendingActionRepo.create(db, {
          action_type: "reject",
          payment_id: paymentId,
          member_id: m.id,
        });

        const sent = await adapter.sendMessage({
          chatId: link.external_id,
          text,
          parseMode: "Markdown",
          buttons: [
            [
              { label: "✅ Aprovar", payload: `approve:${approveAction.action_id}` },
              { label: "❌ Rejeitar", payload: `reject:${rejectAction.action_id}` },
            ],
          ],
        });

        await paymentMessageRepo.create(db, {
          payment_id: paymentId,
          member_id: m.id,
          channel: link.channel,
          chat_id: sent.chatId,
          message_id: sent.messageId,
        });
      }
    }
  }

  private async formatProposalMessage(paymentId: string): Promise<string> {
    const { db } = this.deps;
    const { data: p } = await db
      .from("payments")
      .select("*, dao:daos(*), proposer:members!payments_proposed_by_member_id_fkey(*)")
      .eq("id", paymentId)
      .single();
    if (!p) return "Payment not found.";

    const dest = p.destination_label ? `@${p.destination_label}` : `\`${truncate(p.destination_pubkey)}\``;
    const proposer = p.proposer?.display_name ?? truncate(p.proposer?.pubkey ?? "");
    const memoLine = p.memo ? `\n📝 _${p.memo}_` : "";

    return [
      `💸 *New payment proposal*`,
      ``,
      `*${p.amount} USDC* → ${dest}`,
      `Proposed by: ${proposer}${memoLine}`,
      ``,
      `_DAO: ${p.dao.name}_`,
    ].join("\n");
  }

  private async getDaoOrFail(daoId: string): Promise<Dao | null> {
    const { data } = await this.deps.db.from("daos").select("*").eq("id", daoId).single();
    return data;
  }
}

function truncate(s: string, n = 4): string {
  if (s.length <= n * 2 + 3) return s;
  return `${s.slice(0, n)}...${s.slice(-n)}`;
}
