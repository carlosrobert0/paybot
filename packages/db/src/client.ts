import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type {
  Channel,
  Dao,
  Member,
  ChannelLink,
  Contact,
  Payment,
  PaymentMessage,
  PendingAction,
} from "./types.js";
import { randomBytes } from "node:crypto";

export type Db = SupabaseClient;

export function createDb(env: NodeJS.ProcessEnv = process.env): Db {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required");
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// =====================================================
// Repositories — high-level queries
// =====================================================

export const daoRepo = {
  async findByMultisigPda(db: Db, pda: string): Promise<Dao | null> {
    const { data, error } = await db.from("daos").select("*").eq("multisig_pda", pda).maybeSingle();
    if (error) throw error;
    return data;
  },
  async create(db: Db, input: Omit<Dao, "id" | "created_at">): Promise<Dao> {
    const { data, error } = await db.from("daos").insert(input).select().single();
    if (error) throw error;
    return data;
  },
};

export const memberRepo = {
  async findByPubkey(db: Db, daoId: string, pubkey: string): Promise<Member | null> {
    const { data, error } = await db
      .from("members")
      .select("*")
      .eq("dao_id", daoId)
      .eq("pubkey", pubkey)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  async listByDao(db: Db, daoId: string): Promise<Member[]> {
    const { data, error } = await db.from("members").select("*").eq("dao_id", daoId);
    if (error) throw error;
    return data ?? [];
  },
  async upsert(db: Db, input: Omit<Member, "id" | "created_at">): Promise<Member> {
    const { data, error } = await db
      .from("members")
      .upsert(input, { onConflict: "dao_id,pubkey" })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};

export const channelLinkRepo = {
  async findByExternalId(
    db: Db,
    channel: Channel,
    externalId: string,
  ): Promise<(ChannelLink & { member: Member }) | null> {
    const { data, error } = await db
      .from("channel_links")
      .select("*, member:members(*)")
      .eq("channel", channel)
      .eq("external_id", externalId)
      .maybeSingle();
    if (error) throw error;
    return data as never;
  },
  async create(db: Db, input: Omit<ChannelLink, "id" | "linked_at">): Promise<ChannelLink> {
    const { data, error } = await db.from("channel_links").insert(input).select().single();
    if (error) throw error;
    return data;
  },
};

export const contactRepo = {
  async findByNickname(db: Db, daoId: string, nickname: string): Promise<Contact | null> {
    const { data, error } = await db
      .from("contacts")
      .select("*")
      .eq("dao_id", daoId)
      .eq("nickname", nickname.toLowerCase())
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  async listByDao(db: Db, daoId: string): Promise<Contact[]> {
    const { data, error } = await db
      .from("contacts")
      .select("*")
      .eq("dao_id", daoId)
      .order("nickname", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },
  async upsert(
    db: Db,
    input: Omit<Contact, "id" | "created_at">,
  ): Promise<Contact> {
    const { data, error } = await db
      .from("contacts")
      .upsert(input, { onConflict: "dao_id,nickname" })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};

export const paymentRepo = {
  async create(
    db: Db,
    input: Omit<Payment, "id" | "created_at" | "updated_at">,
  ): Promise<Payment> {
    const { data, error } = await db.from("payments").insert(input).select().single();
    if (error) throw error;
    return data;
  },
  async findByProposalPda(db: Db, pda: string): Promise<Payment | null> {
    const { data, error } = await db
      .from("payments")
      .select("*")
      .eq("proposal_pda", pda)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  async updateStatus(
    db: Db,
    id: string,
    status: Payment["status"],
    extra?: Partial<Payment>,
  ): Promise<void> {
    const { error } = await db
      .from("payments")
      .update({ status, updated_at: new Date().toISOString(), ...extra })
      .eq("id", id);
    if (error) throw error;
  },
};

export const paymentMessageRepo = {
  async create(
    db: Db,
    input: Omit<PaymentMessage, "id" | "sent_at">,
  ): Promise<PaymentMessage> {
    const { data, error } = await db.from("payment_messages").insert(input).select().single();
    if (error) throw error;
    return data;
  },
  async listByPayment(db: Db, paymentId: string): Promise<PaymentMessage[]> {
    const { data, error } = await db
      .from("payment_messages")
      .select("*")
      .eq("payment_id", paymentId);
    if (error) throw error;
    return data ?? [];
  },
};

export const pendingActionRepo = {
  /**
   * Cria action com short ID URL-safe. Expira em 15 min.
   */
  async create(
    db: Db,
    input: Omit<PendingAction, "id" | "action_id" | "expires_at" | "consumed_at" | "created_at" | "signature" | "serialized_tx"> &
      Partial<Pick<PendingAction, "serialized_tx">>,
  ): Promise<PendingAction> {
    const actionId = randomBytes(8).toString("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const { data, error } = await db
      .from("pending_actions")
      .insert({ ...input, action_id: actionId, expires_at: expiresAt })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
  async findByActionId(db: Db, actionId: string): Promise<PendingAction | null> {
    const { data, error } = await db
      .from("pending_actions")
      .select("*")
      .eq("action_id", actionId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  async markConsumed(db: Db, id: string, signature: string): Promise<void> {
    const { error } = await db
      .from("pending_actions")
      .update({ consumed_at: new Date().toISOString(), signature })
      .eq("id", id);
    if (error) throw error;
  },
  async setSerializedTx(db: Db, id: string, txBase64: string): Promise<void> {
    const { error } = await db
      .from("pending_actions")
      .update({ serialized_tx: txBase64 })
      .eq("id", id);
    if (error) throw error;
  },
};

export const auditRepo = {
  async log(
    db: Db,
    input: { daoId?: string; memberId?: string; action: string; details?: object },
  ): Promise<void> {
    await db.from("audit_log").insert({
      dao_id: input.daoId,
      member_id: input.memberId,
      action: input.action,
      details: input.details ?? null,
    });
  },
};
