/**
 * Cria um SPL token "USDC-Demo" controlado pelo fee-payer e funda o vault.
 *
 * Pra demo: como o spl-token-faucet.com pode falhar ou estar lento,
 * mintamos nosso próprio token (6 decimais, igual USDC) e damos 10000
 * unidades pro vault. O bot vai mostrar "USDC" nas mensagens — beleza,
 * é demo.
 *
 * Após rodar, atualiza USDC_MINT_DEVNET no .env automaticamente.
 *
 * Uso:
 *   pnpm tsx scripts/mint-demo-token.ts
 */

import "dotenv/config";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import fs from "node:fs";
import path from "node:path";

async function main() {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");

  const feePayerJson = JSON.parse(
    fs.readFileSync("./fee-payer.json", "utf8"),
  ) as number[];
  const feePayer = Keypair.fromSecretKey(Uint8Array.from(feePayerJson));

  const multisigPdaStr = process.env.DEMO_MULTISIG_PDA;
  if (!multisigPdaStr) {
    console.error("✗ DEMO_MULTISIG_PDA missing in .env");
    process.exit(1);
  }
  const multisigPda = new PublicKey(multisigPdaStr);
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });

  console.log(`Fee-payer: ${feePayer.publicKey.toBase58()}`);
  console.log(`Vault PDA: ${vaultPda.toBase58()}`);

  console.log("\n📝 Creating new SPL token mint (6 decimals)...");
  const mint = await createMint(
    connection,
    feePayer, // payer
    feePayer.publicKey, // mint authority
    null, // freeze authority
    6, // decimals (igual USDC)
  );
  console.log(`✓ Mint created: ${mint.toBase58()}`);

  console.log("\n📝 Creating vault ATA...");
  const vaultAta = await getOrCreateAssociatedTokenAccount(
    connection,
    feePayer, // payer
    mint,
    vaultPda,
    true, // allowOwnerOffCurve = true porque vault é um PDA
  );
  console.log(`✓ Vault ATA: ${vaultAta.address.toBase58()}`);

  console.log("\n📝 Minting 10000 tokens to vault...");
  const amount = 10000n * 10n ** 6n; // 10000 USDC-Demo
  const mintSig = await mintTo(
    connection,
    feePayer,
    mint,
    vaultAta.address,
    feePayer, // authority
    amount,
  );
  console.log(`✓ Minted. Sig: ${mintSig}`);

  // Confirma saldo
  const balance = await connection.getTokenAccountBalance(vaultAta.address);
  console.log(`✓ Vault balance: ${balance.value.uiAmount} tokens`);

  // Atualiza .env
  const envPath = path.resolve("./.env");
  let env = fs.readFileSync(envPath, "utf8");
  if (/^USDC_MINT_DEVNET=.*$/m.test(env)) {
    env = env.replace(
      /^USDC_MINT_DEVNET=.*$/m,
      `USDC_MINT_DEVNET=${mint.toBase58()}`,
    );
  } else {
    env += `\nUSDC_MINT_DEVNET=${mint.toBase58()}\n`;
  }
  fs.writeFileSync(envPath, env);

  console.log(
    `\n✅ Done. USDC_MINT_DEVNET set to ${mint.toBase58()} in .env`,
  );
  console.log(
    `   Explorer: https://explorer.solana.com/address/${mint.toBase58()}?cluster=devnet`,
  );
}

main().catch((err) => {
  console.error("\n❌ Failed:", err);
  process.exit(1);
});
