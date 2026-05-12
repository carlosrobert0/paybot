/**
 * LinkService
 * ============
 * Fluxo de /link:
 *   1. User digita /link
 *   2. Bot gera nonce, retorna deeplink Solana Pay sign-message
 *   3. User assina no Phantom
 *   4. Phantom faz GET no nosso endpoint, devolvemos a mensagem
 *   5. Phantom POSTa de volta com {pubkey, signature}
 *   6. Verificamos signature, achamos member daquele pubkey, criamos channel_link
 */

import { generateLinkNonce, verifySignedMessage, isNonceFresh } from "./signature.js";
import {
  pendingActionRepo,
  channelLinkRepo,
  memberRepo,
  auditRepo,
  type Db,
  type Channel,
} from "@paybot/db";

export interface LinkServiceDeps {
  db: Db;
  appBaseUrl: string;
}

export class LinkService {
  constructor(private readonly deps: LinkServiceDeps) {}

  /**
   * Cria pending_action de tipo "link" e retorna o nonce + URL de assinatura
   */
  async startLink(channel: Channel, externalId: string, externalUsername?: string) {
    const nonce = generateLinkNonce();
    const action = await pendingActionRepo.create(this.deps.db, {
      action_type: "link",
      payment_id: null,
      member_id: null,
      // armazenamos o nonce + dados do user no signature/serialized_tx por hack
      // numa próxima iteração, criar tabela link_requests dedicada
    });

    // workaround: salvar contexto numa tabela ou num row.metadata
    // para o MVP, retornamos diretamente — endpoint usa actionId pra recriar
    const url = `${this.deps.appBaseUrl}/link/${action.action_id}?ch=${channel}&u=${encodeURIComponent(externalId)}`;
    return { nonce, url, actionId: action.action_id };
  }

  /**
   * Confirma linking. Chamado pelo endpoint POST após user assinar.
   */
  async confirmLink(opts: {
    actionId: string;
    channel: Channel;
    externalId: string;
    externalUsername?: string;
    pubkey: string;
    signatureBase58: string;
    nonce: string;
  }): Promise<{ ok: true; memberId: string } | { ok: false; error: string }> {
    const { db } = this.deps;
    const action = await pendingActionRepo.findByActionId(db, opts.actionId);
    if (!action) return { ok: false, error: "Action not found" };
    if (action.consumed_at) return { ok: false, error: "Action already used" };

    if (!isNonceFresh(opts.nonce)) {
      return { ok: false, error: "Nonce expired" };
    }

    const valid = verifySignedMessage({
      pubkey: opts.pubkey,
      message: opts.nonce,
      signatureBase58: opts.signatureBase58,
    });
    if (!valid) return { ok: false, error: "Invalid signature" };

    // Buscar member pelo pubkey em qualquer DAO
    const { data: member } = await db
      .from("members")
      .select("*")
      .eq("pubkey", opts.pubkey)
      .maybeSingle();
    if (!member) {
      return {
        ok: false,
        error: `Pubkey ${opts.pubkey.slice(0, 8)}... is not a member of any DAO on PayBot.`,
      };
    }

    await channelLinkRepo.create(db, {
      member_id: member.id,
      channel: opts.channel,
      external_id: opts.externalId,
      external_username: opts.externalUsername ?? null,
      link_proof_signature: opts.signatureBase58,
      link_proof_nonce: opts.nonce,
    });

    await pendingActionRepo.markConsumed(db, action.id, opts.signatureBase58);
    await auditRepo.log(db, {
      daoId: member.dao_id,
      memberId: member.id,
      action: "channel.linked",
      details: { channel: opts.channel, externalId: opts.externalId },
    });

    return { ok: true, memberId: member.id };
  }
}
