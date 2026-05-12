import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

export interface SolanaConfig {
  connection: Connection;
  feePayer: Keypair;
  usdcMint: PublicKey;
}

/**
 * Carrega configuração Solana das env vars.
 * Suporta dois formatos de FEE_PAYER_SECRET_KEY:
 *  - Base58 string (formato Phantom export)
 *  - JSON array `[1,2,3,...]` (formato solana-keygen)
 */
export function loadSolanaConfig(env: NodeJS.ProcessEnv = process.env): SolanaConfig {
  const rpcUrl = env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");

  const secretKeyRaw = env.FEE_PAYER_SECRET_KEY;
  if (!secretKeyRaw) {
    throw new Error("FEE_PAYER_SECRET_KEY missing in env");
  }

  let secretKey: Uint8Array;
  if (secretKeyRaw.trim().startsWith("[")) {
    secretKey = Uint8Array.from(JSON.parse(secretKeyRaw));
  } else {
    secretKey = bs58.decode(secretKeyRaw.trim());
  }
  const feePayer = Keypair.fromSecretKey(secretKey);

  const usdcMint = new PublicKey(
    env.USDC_MINT_DEVNET ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  );

  return { connection, feePayer, usdcMint };
}
