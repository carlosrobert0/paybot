/**
 * Signature verification — pra fluxo de /link
 * ============================================
 * Quando um usuário do Telegram quer linkar a wallet dele:
 *   1. Bot gera nonce: "PayBot-link-<uuid>-<timestamp>"
 *   2. Bot pede pro user assinar essa string com sua wallet (deeplink Solana Pay sign-message)
 *   3. User assina no Phantom → retorna {pubkey, signature}
 *   4. Bot verifica que signature é válida pra mensagem + pubkey
 *   5. Bot checa que pubkey é membro do multisig
 *   6. Bot grava channel_link
 */

import nacl from "tweetnacl";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";

export function generateLinkNonce(prefix = "PayBot-link"): string {
  const ts = Date.now();
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}-${ts}`;
}

/**
 * Verifica se `signature` (base58) é uma assinatura válida de `message`
 * feita pelo dono da `pubkey`.
 */
export function verifySignedMessage(opts: {
  pubkey: string;
  message: string;
  signatureBase58: string;
}): boolean {
  try {
    const pk = new PublicKey(opts.pubkey).toBytes();
    const msg = new TextEncoder().encode(opts.message);
    const sig = bs58.decode(opts.signatureBase58);
    return nacl.sign.detached.verify(msg, sig, pk);
  } catch {
    return false;
  }
}

/**
 * Verifica que nonce não está expirado (15 min de janela)
 */
export function isNonceFresh(nonce: string, windowMs = 15 * 60 * 1000): boolean {
  const match = /-(\d+)$/.exec(nonce);
  if (!match) return false;
  const ts = Number(match[1]);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < windowMs;
}
