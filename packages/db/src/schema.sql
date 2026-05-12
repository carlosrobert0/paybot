-- =====================================================
-- PayBot — Supabase Schema
-- =====================================================
-- Run this in Supabase SQL Editor on a new project.
-- Multi-tenant from day 1: every row scoped to a `dao`.
-- =====================================================

-- ----- daos -----
-- One row per DAO/team using PayBot
create table if not exists daos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  multisig_pda text not null unique, -- Squads multisig pubkey (base58)
  vault_pda text not null, -- derived, cached for convenience
  threshold int not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_daos_multisig on daos (multisig_pda);

-- ----- members -----
-- A wallet that is a member of a DAO's multisig
create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  dao_id uuid not null references daos (id) on delete cascade,
  pubkey text not null, -- Solana wallet pubkey
  display_name text,
  created_at timestamptz not null default now(),
  unique (dao_id, pubkey)
);

create index if not exists idx_members_dao on members (dao_id);

-- ----- channel_links -----
-- Links a Telegram/WhatsApp user to a member (wallet) via signed message
create table if not exists channel_links (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members (id) on delete cascade,
  channel text not null check (channel in ('telegram', 'whatsapp')),
  external_id text not null, -- Telegram user_id or WA phone number
  external_username text,
  -- Proof: assinatura de mensagem nonce do user, valida que é dono da wallet
  link_proof_signature text not null,
  link_proof_nonce text not null,
  linked_at timestamptz not null default now(),
  unique (channel, external_id)
);

create index if not exists idx_channel_links_lookup on channel_links (channel, external_id);
create index if not exists idx_channel_links_member on channel_links (member_id);

-- ----- contacts -----
-- Address book per DAO: nicknames → pubkeys
-- Permite "/pay 500 USDC para @joao" mesmo se @joao não é membro do multisig
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  dao_id uuid not null references daos (id) on delete cascade,
  nickname text not null, -- ex: "joao", sem @
  pubkey text not null,
  added_by_member_id uuid references members (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (dao_id, nickname)
);

create index if not exists idx_contacts_dao on contacts (dao_id);

-- ----- payments -----
-- One row per payment proposal, joined to onchain proposal PDA
create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  dao_id uuid not null references daos (id) on delete cascade,
  proposed_by_member_id uuid references members (id) on delete set null,
  destination_pubkey text not null,
  destination_label text, -- "joao" se veio de contact lookup
  amount numeric(20, 6) not null, -- USDC
  token_mint text not null,
  memo text,

  -- Squads onchain refs
  transaction_index bigint not null,
  transaction_pda text not null,
  proposal_pda text not null unique,

  -- Status mirror onchain (sync via webhook)
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'executed', 'cancelled', 'failed')),
  execution_signature text, -- tx signature when executed

  -- Channel context (where it was proposed from)
  source_channel text check (source_channel in ('telegram', 'whatsapp')),
  source_chat_id text,
  source_message_id text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payments_dao on payments (dao_id);
create index if not exists idx_payments_proposal on payments (proposal_pda);
create index if not exists idx_payments_status on payments (status) where status = 'pending';

-- ----- payment_messages -----
-- Tracks the inline-button messages we sent to each signer, so we can
-- edit them when status changes ("✓ Approved by Maria")
create table if not exists payment_messages (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  channel text not null,
  chat_id text not null,
  message_id text not null,
  sent_at timestamptz not null default now(),
  unique (payment_id, member_id)
);

create index if not exists idx_payment_messages_payment on payment_messages (payment_id);

-- ----- pending_actions -----
-- Short-lived tokens for sign deeplinks. User clicks button → row is created
-- with action_id, then Phantom hits /api/sign/:action_id to fetch the tx.
create table if not exists pending_actions (
  id uuid primary key default gen_random_uuid(),
  action_id text not null unique, -- short ID used in URL
  action_type text not null check (action_type in ('approve', 'reject', 'link')),
  payment_id uuid references payments (id) on delete cascade,
  member_id uuid references members (id) on delete cascade,
  serialized_tx text, -- base64 (filled lazily)
  expires_at timestamptz not null,
  consumed_at timestamptz,
  signature text, -- broadcast signature once submitted
  created_at timestamptz not null default now()
);

create index if not exists idx_pending_actions_lookup on pending_actions (action_id);
create index if not exists idx_pending_actions_expiry on pending_actions (expires_at)
  where consumed_at is null;

-- ----- audit_log -----
-- Every action for auditability (judges and DAO governance care about this)
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  dao_id uuid references daos (id) on delete cascade,
  member_id uuid references members (id) on delete set null,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_dao on audit_log (dao_id, created_at desc);

-- =====================================================
-- RLS — disabled for now since we use service_role from server.
-- Enable + add policies when adding a public web dashboard.
-- =====================================================
-- alter table daos enable row level security;
-- alter table members enable row level security;
-- ... etc.
