/**
 * Create Squads multisig via SDK — sem precisar da UI devnet.squads.so.
 *
 * O fee-payer (que já tem SOL devnet) cria o multisig onchain pagando todas
 * as fees. Não precisa de Phantom/MetaMask/wallet conectada.
 *
 * Uso:
 *   pnpm tsx scripts/create-squad.ts <member1-pubkey> <member2-pubkey>
 *
 * Estrutura criada:
 *   - Member 1: pubkey passada (permissions: All)
 *   - Member 2: pubkey passada (permissions: All)
 *   - Member 3: fee-payer (permissions: Proposer + Executor)
 *   - Threshold: 2 of 3
 *
 * Após criar, atualiza o DEMO_MULTISIG_PDA no .env automaticamente.
 */

import "dotenv/config";
import * as multisig from "@sqds/multisig";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";

const { Permission, Permissions } = multisig.types;

async function main() {
  const [member1Arg, member2Arg] = process.argv.slice(2);
  if (!member1Arg || !member2Arg) {
    console.error(
      "Usage: pnpm tsx scripts/create-squad.ts <member1-pubkey> <member2-pubkey>",
    );
    process.exit(1);
  }

  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");

  const feePayerJson = JSON.parse(
    fs.readFileSync("./fee-payer.json", "utf8"),
  ) as number[];
  const feePayer = Keypair.fromSecretKey(Uint8Array.from(feePayerJson));

  const member1 = new PublicKey(member1Arg);
  const member2 = new PublicKey(member2Arg);

  const balance = await connection.getBalance(feePayer.publicKey);
  console.log(`Fee-payer: ${feePayer.publicKey.toBase58()}`);
  console.log(`Fee-payer balance: ${balance / 1e9} SOL`);
  if (balance < 0.05 * 1e9) {
    console.error("✗ Fee-payer needs at least 0.05 SOL devnet. Airdrop more.");
    process.exit(1);
  }

  // createKey = keypair efêmero que serve de seed pro PDA do multisig
  const createKey = Keypair.generate();
  const [multisigPda] = multisig.getMultisigPda({
    createKey: createKey.publicKey,
  });
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });

  // Lê programConfig pra pegar o treasury (onde a creation fee é depositada)
  const [programConfigPda] = multisig.getProgramConfigPda({});
  const programConfig =
    await multisig.accounts.ProgramConfig.fromAccountAddress(
      connection,
      programConfigPda,
    );
  const treasury = programConfig.treasury;

  const members = [
    { key: member1, permissions: Permissions.all() },
    { key: member2, permissions: Permissions.all() },
    {
      key: feePayer.publicKey,
      permissions: Permissions.fromPermissions([
        Permission.Initiate,
        Permission.Execute,
      ]),
    },
  ];

  console.log("\n📝 Creating multisig:");
  console.log(`  Member 1: ${member1.toBase58()}  (All)`);
  console.log(`  Member 2: ${member2.toBase58()}  (All)`);
  console.log(
    `  Member 3: ${feePayer.publicKey.toBase58()}  (Proposer + Executor)`,
  );
  console.log(`  Threshold: 2 of 3`);
  console.log(`  Multisig PDA (computed): ${multisigPda.toBase58()}`);
  console.log(`  Vault PDA: ${vaultPda.toBase58()}`);

  const sig = await multisig.rpc.multisigCreateV2({
    connection,
    treasury,
    createKey,
    creator: feePayer,
    multisigPda,
    configAuthority: null,
    threshold: 2,
    members,
    timeLock: 0,
    rentCollector: null,
    memo: "PayBot demo multisig",
  });

  await connection.confirmTransaction(sig, "confirmed");

  console.log("\n✅ Multisig created onchain!");
  console.log(`  Signature: ${sig}`);
  console.log(
    `  Explorer:  https://explorer.solana.com/tx/${sig}?cluster=devnet`,
  );

  // Atualiza .env
  const envPath = path.resolve("./.env");
  let env = fs.readFileSync(envPath, "utf8");
  if (/^DEMO_MULTISIG_PDA=.*$/m.test(env)) {
    env = env.replace(
      /^DEMO_MULTISIG_PDA=.*$/m,
      `DEMO_MULTISIG_PDA=${multisigPda.toBase58()}`,
    );
  } else {
    env += `\nDEMO_MULTISIG_PDA=${multisigPda.toBase58()}\n`;
  }
  fs.writeFileSync(envPath, env);
  console.log(`\n✅ .env updated: DEMO_MULTISIG_PDA=${multisigPda.toBase58()}`);
  console.log(`\nNext: fund the vault with USDC devnet`);
  console.log(`  Vault: ${vaultPda.toBase58()}`);
  console.log(`  Faucet: https://spl-token-faucet.com/?token-name=USDC-Dev`);
}

main().catch((err) => {
  console.error("\n❌ Failed:", err);
  process.exit(1);
});
