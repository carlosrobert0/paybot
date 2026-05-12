/**
 * Test script — Dia 1 critério de saída
 * ======================================
 * Valida que conseguimos:
 *   1. Conectar à devnet
 *   2. Ler um multisig existente
 *   3. Construir tx de pagamento USDC
 *   4. Propor a tx (cria vault tx + proposal)
 *
 * Pré-requisitos:
 *   - Crie um multisig em https://devnet.squads.so/
 *   - Coloque o pubkey em DEMO_MULTISIG_PDA no .env
 *   - Adicione FEE_PAYER_SECRET_KEY como member com permissão Proposer
 *   - Funde o vault com USDC devnet (faucet: https://spl-token-faucet.com/)
 *
 * Run: pnpm test:squads
 */

import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PublicKey } from "@solana/web3.js";
import { loadSolanaConfig, SquadsClient } from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

async function main() {
  console.log("🧪 PayBot — Squads devnet test\n");

  const cfg = loadSolanaConfig();
  console.log("✓ RPC:", cfg.connection.rpcEndpoint);
  console.log("✓ Fee payer:", cfg.feePayer.publicKey.toBase58());

  const balance = await cfg.connection.getBalance(cfg.feePayer.publicKey);
  console.log(`✓ Fee payer balance: ${balance / 1e9} SOL`);
  if (balance < 0.05 * 1e9) {
    console.warn("⚠ Low balance. Run: solana airdrop 2 <pubkey> --url devnet");
  }

  const multisigPdaStr = process.env.DEMO_MULTISIG_PDA;
  if (!multisigPdaStr) {
    console.error("✗ DEMO_MULTISIG_PDA missing in .env");
    console.error("  Create one at: https://devnet.squads.so/");
    process.exit(1);
  }
  const multisigPda = new PublicKey(multisigPdaStr);

  const client = new SquadsClient(cfg.connection, cfg.feePayer);

  console.log("\n📡 Reading multisig...");
  const ms = await client.getMultisig(multisigPda);
  console.log(`✓ Threshold: ${ms.threshold}`);
  console.log(`✓ Members: ${ms.members.length}`);
  ms.members.forEach((m, i) => {
    console.log(`  [${i}] ${m.key.toBase58()} perms=${m.permissions.mask}`);
  });
  console.log(`✓ Vault PDA: ${ms.vaultPda.toBase58()}`);
  console.log(`✓ Next tx index: ${ms.transactionIndex + 1n}`);

  // Teste de construção (sem enviar)
  const dummyDest = new PublicKey("11111111111111111111111111111112"); // SystemProgram = lixeira
  const ix = client.buildUsdcTransferIx({
    vaultPda: ms.vaultPda,
    destination: dummyDest,
    usdcMint: cfg.usdcMint,
    amount: 1, // 1 USDC
  });
  console.log("\n✓ Built USDC transfer ix:");
  console.log(`  programId: ${ix.programId.toBase58()}`);
  console.log(`  keys: ${ix.keys.length}`);

  console.log("\n✅ All checks passed. Ready to propose payments.");
  console.log("\nNext: enable PROPOSE_LIVE=1 to actually create a proposal onchain.");

  if (process.env.PROPOSE_LIVE === "1") {
    console.log("\n🚀 PROPOSE_LIVE=1 — creating real proposal...");
    const result = await client.proposePayment({
      multisigPda,
      vaultPda: ms.vaultPda,
      paymentIx: ix,
      creator: cfg.feePayer.publicKey,
      transactionIndex: ms.transactionIndex + 1n,
    });
    console.log("✓ Proposal created!");
    console.log(`  tx PDA: ${result.transactionPda.toBase58()}`);
    console.log(`  proposal PDA: ${result.proposalPda.toBase58()}`);
    console.log(`  signature: https://explorer.solana.com/tx/${result.signature}?cluster=devnet`);
  }
}

main().catch((err) => {
  console.error("\n❌ Test failed:", err);
  process.exit(1);
});
