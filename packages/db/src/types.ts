/**
 * Database types — mirroring schema.sql
 * Para gerar tipos automáticos rode:
 *   npx supabase gen types typescript --project-id <id> > generated.ts
 */

export interface Dao {
  id: string;
  name: string;
  multisig_pda: string;
  vault_pda: string;
  threshold: number;
  created_at: string;
}

export interface Member {
  id: string;
  dao_id: string;
  pubkey: string;
  display_name: string | null;
  created_at: string;
}

export type Channel = "telegram" | "whatsapp";

export interface ChannelLink {
  id: string;
  member_id: string;
  channel: Channel;
  external_id: string;
  external_username: string | null;
  link_proof_signature: string;
  link_proof_nonce: string;
  linked_at: string;
}

export interface Contact {
  id: string;
  dao_id: string;
  nickname: string;
  pubkey: string;
  added_by_member_id: string | null;
  created_at: string;
}

export type PaymentStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "executed"
  | "cancelled"
  | "failed";

export interface Payment {
  id: string;
  dao_id: string;
  proposed_by_member_id: string | null;
  destination_pubkey: string;
  destination_label: string | null;
  amount: number;
  token_mint: string;
  memo: string | null;
  transaction_index: string; // bigint as string
  transaction_pda: string;
  proposal_pda: string;
  status: PaymentStatus;
  execution_signature: string | null;
  source_channel: Channel | null;
  source_chat_id: string | null;
  source_message_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentMessage {
  id: string;
  payment_id: string;
  member_id: string;
  channel: Channel;
  chat_id: string;
  message_id: string;
  sent_at: string;
}

export type ActionType = "approve" | "reject" | "link";

export interface PendingAction {
  id: string;
  action_id: string;
  action_type: ActionType;
  payment_id: string | null;
  member_id: string | null;
  serialized_tx: string | null;
  expires_at: string;
  consumed_at: string | null;
  signature: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  dao_id: string | null;
  member_id: string | null;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
}
