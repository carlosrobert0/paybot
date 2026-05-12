/**
 * PayBot — Telegram bot entrypoint
 * =================================
 * Wires up:
 *   - TelegramAdapter (Telegraf)
 *   - PaymentService, ApprovalService, LinkService (channel-agnostic)
 *   - HTTP server pra Solana Pay deeplinks
 */

import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

import { TelegramAdapter } from "./adapter.js";
import { createServer } from "./server.js";
import {
  PaymentService,
  ApprovalService,
  LinkService,
  parseCommand,
  type Intent,
} from "@paybot/core";
import { createDb, channelLinkRepo, contactRepo } from "@paybot/db";
import { loadSolanaConfig, SquadsClient, PublicKey } from "@paybot/solana";
import type {
  IncomingMessage,
  ButtonCallback,
  MessagingAdapter,
  Channel,
} from "@paybot/messaging";

async function main() {
  console.log("🚀 PayBot Telegram — booting...");

  // ----- env -----
  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!tgToken) throw new Error("TELEGRAM_BOT_TOKEN missing");
  const appBaseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const port = Number(process.env.PORT ?? 3000);

  // ----- infra -----
  const db = createDb();
  const solana = loadSolanaConfig();
  const squads = new SquadsClient(solana.connection, solana.feePayer);

  // ----- adapter map (extensível pra WhatsApp depois) -----
  const adapters: Record<Channel, MessagingAdapter | undefined> = {
    telegram: undefined,
    whatsapp: undefined,
  };

  const tg = new TelegramAdapter(tgToken);
  adapters.telegram = tg;

  // ----- services -----
  const paymentService = new PaymentService({
    db,
    squads,
    usdcMint: solana.usdcMint,
    appBaseUrl,
    adapters,
  });
  const approvalService = new ApprovalService({
    db,
    squads,
    appBaseUrl,
    adapters,
  });
  const linkService = new LinkService({ db, appBaseUrl });

  // ----- handlers -----
  tg.setHandlers({
    onCommand: async (msg: IncomingMessage) => {
      const intent = parseCommand(msg.text);
      await handleIntent(intent, msg);
    },
    onMessage: async (msg) => {
      // ignora mensagens não-comando por ora
      console.log(`[msg] ${msg.user.username}: ${msg.text}`);
    },
    onButton: async (cb: ButtonCallback) => {
      await approvalService.handleButton(cb);
    },
  });

  async function handleIntent(intent: Intent, msg: IncomingMessage) {
    const adapter = adapters[msg.channel]!;

    switch (intent.kind) {
      case "start":
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: WELCOME,
          parseMode: "Markdown",
        });
        return;

      case "help":
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: HELP,
          parseMode: "Markdown",
        });
        return;

      case "link": {
        const { url } = await linkService.startLink(
          msg.channel,
          msg.user.externalId,
          msg.user.username,
        );
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: [
            "🔗 *Link your wallet*",
            "",
            `[Open signing page](${url})`,
            "",
            "_You'll sign a message with Phantom — no SOL spent._",
          ].join("\n"),
          parseMode: "Markdown",
        });
        return;
      }

      case "balance": {
        const link = await channelLinkRepo.findByExternalId(
          db,
          msg.channel,
          msg.user.externalId,
        );
        if (!link) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: "You haven't linked a wallet yet. Use /link.",
          });
          return;
        }

        const { data: dao } = await db
          .from("daos")
          .select("*")
          .eq("id", link.member.dao_id)
          .single();
        if (!dao) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: "DAO not found (inconsistent state).",
          });
          return;
        }

        const balance = await squads.getVaultUsdcBalance({
          vaultPda: new PublicKey(dao.vault_pda),
          usdcMint: solana.usdcMint,
        });

        await adapter.sendMessage({
          chatId: msg.chatId,
          text: [
            `💰 *${dao.name}*`,
            ``,
            `Vault: \`${shortPk(dao.vault_pda)}\``,
            `Balance: *${balance.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC*`,
            `Threshold: ${dao.threshold} approvals`,
            ``,
            `Your wallet: \`${shortPk(link.member.pubkey)}\``,
          ].join("\n"),
          parseMode: "Markdown",
        });
        return;
      }

      case "pay": {
        const result = await paymentService.propose(intent, {
          channel: msg.channel,
          externalUserId: msg.user.externalId,
          chatId: msg.chatId,
          messageId: msg.messageId,
        });
        if (result.ok) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: [
              "✅ Proposal created!",
              `Waiting for co-signers to approve.`,
              ``,
              `🔗 [View on Squads](https://devnet.v4.squads.so/transactions/${result.proposalPda})`,
            ].join("\n"),
            parseMode: "Markdown",
          });
        } else {
          await adapter.sendMessage({ chatId: msg.chatId, text: `❌ ${result.error}` });
        }
        return;
      }

      case "addContact": {
        const link = await channelLinkRepo.findByExternalId(db, msg.channel, msg.user.externalId);
        if (!link) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: "You haven't linked a wallet yet. Use /link first.",
          });
          return;
        }
        try {
          new PublicKey(intent.pubkey);
        } catch {
          await adapter.sendMessage({ chatId: msg.chatId, text: "❌ Invalid pubkey." });
          return;
        }
        await contactRepo.upsert(db, {
          dao_id: link.member.dao_id,
          nickname: intent.nickname,
          pubkey: intent.pubkey,
          added_by_member_id: link.member.id,
        });
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: `✅ Contact saved: \`@${intent.nickname}\` → \`${shortPk(intent.pubkey)}\`\n\nUse: /pay 100 USDC to @${intent.nickname}`,
          parseMode: "Markdown",
        });
        return;
      }

      case "contacts": {
        const link = await channelLinkRepo.findByExternalId(db, msg.channel, msg.user.externalId);
        if (!link) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: "You haven't linked a wallet yet. Use /link first.",
          });
          return;
        }
        const contacts = await contactRepo.listByDao(db, link.member.dao_id);
        if (contacts.length === 0) {
          await adapter.sendMessage({
            chatId: msg.chatId,
            text: "No contacts yet.\n\nAdd one with: `/addcontact <nick> <pubkey>`",
            parseMode: "Markdown",
          });
          return;
        }
        const lines = contacts.map((c) => `• \`@${c.nickname}\` — \`${shortPk(c.pubkey)}\``);
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: [`📒 *DAO contacts*`, ``, ...lines].join("\n"),
          parseMode: "Markdown",
        });
        return;
      }

      case "error":
        await adapter.sendMessage({ chatId: msg.chatId, text: `⚠️ ${intent.message}` });
        return;

      case "unknown":
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: "Unknown command. Use /help.",
        });
        return;

      default:
        await adapter.sendMessage({
          chatId: msg.chatId,
          text: "Not implemented yet.",
        });
    }
  }

  // ----- server HTTP (Solana Pay endpoints + link page) -----
  createServer({ approvalService, linkService, port });

  // ----- start bot -----
  await tg.start();

  // ----- poller pra detectar aprovações onchain -----
  // Phantom mobile NÃO chama nosso endpoint /broadcast após assinar.
  // Sem polling, o bot nunca sabe que o threshold foi atingido.
  // Squads V4 também não atualiza proposal.status automaticamente —
  // checkAndExecute computa status efetivo e dispara execute quando aprovado.
  const POLL_INTERVAL_MS = Number(process.env.PAYBOT_POLL_INTERVAL_MS ?? 5000);
  const pollHandle = setInterval(() => {
    approvalService.pollAll().catch((err) => {
      console.error("[poll] tick failed:", err instanceof Error ? err.message : err);
    });
  }, POLL_INTERVAL_MS);
  console.log(`[poll] reconciling pending payments every ${POLL_INTERVAL_MS}ms`);

  // graceful shutdown
  const shutdown = async () => {
    console.log("\n👋 shutting down...");
    clearInterval(pollHandle);
    await tg.stop();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

const WELCOME = `👋 *PayBot* — DAO payroll via Telegram

Pay in USDC on Solana through your Squads multisig. Self-custody.

📋 Commands:
/link — link your wallet
/pay — propose a payment
/balance — vault balance
/contacts — saved addresses
/addcontact — add a contact
/help — full guide

_Start with /link_`;

const HELP = `📚 *How to use*

*1. Link your wallet*
\`/link\` → opens a page, connect Phantom, sign one message.

*2. Add contacts*
\`/addcontact joao GxQs1abc...xyz\`
\`/contacts\` lists them all.

*3. Propose a payment*
\`/pay 500 USDC to @joao\`
\`/pay 100 USDC to GxQs1...x9 memo "consulting"\`

*4. Approve (other members)*
You'll get the proposal with buttons. Tap ✅ Approve → Phantom opens → sign → broadcast.

When the threshold is reached, the bot executes automatically.

*5. Balance*
\`/balance\` shows USDC in your DAO vault.

_Devnet only for now._`;

function shortPk(pk: string): string {
  if (pk.length < 12) return pk;
  return `${pk.slice(0, 4)}...${pk.slice(-4)}`;
}

main().catch((err) => {
  console.error("💥 fatal:", err);
  process.exit(1);
});
