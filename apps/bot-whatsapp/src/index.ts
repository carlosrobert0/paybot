/**
 * PayBot — WhatsApp bot entrypoint (stub)
 * =========================================
 * Para ativar:
 *   1. Subir Evolution API local: docker run -p 8080:8080 atendai/evolution-api
 *   2. Criar instância e conectar via QR Code
 *   3. Preencher EVOLUTION_* no .env
 *   4. pnpm dev:whatsapp
 *
 * O resto da lógica (PaymentService, ApprovalService) é IDÊNTICA ao
 * Telegram. Só muda o adapter.
 */

import "dotenv/config";
import { WhatsAppAdapter } from "./adapter.js";

async function main() {
  console.log("🚀 PayBot WhatsApp — booting (stub)...");

  const apiUrl = process.env.EVOLUTION_API_URL;
  const apiKey = process.env.EVOLUTION_API_KEY;
  const instanceName = process.env.EVOLUTION_INSTANCE_NAME;
  if (!apiUrl || !apiKey || !instanceName) {
    console.warn("⚠️ Evolution API env vars not set. WhatsApp adapter will not start.");
    console.warn("   See .env.example");
    process.exit(0);
  }

  const wa = new WhatsAppAdapter({ apiUrl, apiKey, instanceName });
  await wa.start();

  // TODO: integrar igual ao bot Telegram (criar PaymentService etc).
  // Por ora, este arquivo serve como template — a estrutura é igual
  // ao bot-telegram/src/index.ts, só trocando o adapter.

  console.log("[whatsapp] ready (handlers not wired yet)");
}

main().catch((err) => {
  console.error("💥 fatal:", err);
  process.exit(1);
});
