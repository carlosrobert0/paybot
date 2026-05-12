export * from "./config.js";
export * from "./squads-client.js";
export * from "./solana-pay.js";

// Re-export tipos úteis do web3.js pra evitar import duplo
export { PublicKey, Keypair, Connection } from "@solana/web3.js";
