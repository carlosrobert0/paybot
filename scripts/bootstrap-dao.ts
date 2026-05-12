/**
 * Bootstrap script — registra DAO + members no DB
 * =================================================
 * Lê o multisig DEMO_MULTISIG_PDA onchain, cria a DAO no Supabase,
 * insere os members. Roda uma vez, no primeiro setup.
 *
 * Uso:
 *   pnpm tsx scripts/bootstrap-dao.ts "Minha DAO" "Carlos:<pubkey1>" "Bob:<pubkey2>"
 *
 * Args:
 *   1. Nome da DAO
 *   2..N. Members no formato "Nome:pubkey" (opcional — se omitir, lê só do onchain)
 *
 * Idempotente: se DAO já existe, só insere members novos.
 */

import "dotenv/config";
import { PublicKey } from "@solana/web3.js";
import { loadSolanaConfig, SquadsClient } from "../packages/solana/src/index.js";
import { createDb } from "../packages/db/src/index.js";

interface MemberInput {
  pubkey: string;
  name?: string;
}

async function main() {
  const args = process.argv.slice(2);
  const daoName = args[0] ?? "Demo DAO";
  const memberInputs: MemberInput[] = args.slice(1).map((a) => {
    const [name, pubkey] = a.split(":");
    return { name, pubkey: pubkey ?? name };
  });

  console.log(`🚀 Bootstrapping DAO "${daoName}"\n`);

  const cfg = loadSolanaConfig();
  const db = createDb();
  const squads = new SquadsClient(cfg.connection, cfg.feePayer);

  const multisigPdaStr = process.env.DEMO_MULTISIG_PDA;
  if (!multisigPdaStr) throw new Error("DEMO_MULTISIG_PDA missing in .env");
  const multisigPda = new PublicKey(multisigPdaStr);

  // 1. Ler multisig onchain
  console.log("📡 Reading multisig onchain...");
  const ms = await squads.getMultisig(multisigPda);
  console.log(`   threshold: ${ms.threshold}`);
  console.log(`   members:   ${ms.members.length}`);
  console.log(`   vault:     ${ms.vaultPda.toBase58()}\n`);

  // 2. Upsert DAO
  const { data: existing } = await db
    .from("daos")
    .select("*")
    .eq("multisig_pda", multisigPda.toBase58())
    .maybeSingle();

  let daoId: string;
  if (existing) {
    daoId = existing.id;
    console.log(`✓ DAO already exists: ${daoId}`);
  } else {
    const { data, error } = await db
      .from("daos")
      .insert({
        name: daoName,
        multisig_pda: multisigPda.toBase58(),
        vault_pda: ms.vaultPda.toBase58(),
        threshold: ms.threshold,
      })
      .select()
      .single();
    if (error) throw error;
    daoId = data.id;
    console.log(`✓ Created DAO: ${daoId}`);
  }

  // 3. Mesclar members onchain + nomes informados via CLI
  const namesByPubkey = new Map<string, string>();
  for (const m of memberInputs) {
    namesByPubkey.set(m.pubkey, m.name ?? "");
  }

  console.log("\n👥 Inserting members:");
  for (const m of ms.members) {
    const pubkey = m.key.toBase58();
    const name = namesByPubkey.get(pubkey);
    const { data, error } = await db
      .from("members")
      .upsert(
        {
          dao_id: daoId,
          pubkey,
          display_name: name ?? null,
        },
        { onConflict: "dao_id,pubkey" },
      )
      .select()
      .single();
    if (error) throw error;
    console.log(`   ✓ ${name ?? "(no name)"} — ${pubkey} [perms=${m.permissions.mask}]`);
  }

  console.log("\n✅ Bootstrap complete.");
  console.log(`   DAO ID: ${daoId}`);
  console.log("\nPróximos passos:");
  console.log("   1. pnpm dev:telegram");
  console.log("   2. /link no bot pra vincular sua wallet");
  console.log("   3. /addcontact joao <pubkey>  — pra usar @joao no /pay");
}

main().catch((err) => {
  console.error("\n❌ Bootstrap failed:", err);
  process.exit(1);
});
