/**
 * Command parser
 * ===============
 * Parses bot commands into structured intents.
 *
 *   /pay 500 USDC para @joao memo "rent april"
 *   /pay 100 to GxQs1...x9 memo "consulting"
 *   /balance
 *   /link
 *   /contacts
 *   /help
 */

import { PublicKey } from "@solana/web3.js";

export type Intent =
  | { kind: "pay"; amount: number; token: "USDC" | "SOL"; destination: Destination; memo?: string }
  | { kind: "balance" }
  | { kind: "link" }
  | { kind: "contacts" }
  | { kind: "addContact"; nickname: string; pubkey: string }
  | { kind: "help" }
  | { kind: "start" }
  | { kind: "unknown"; raw: string }
  | { kind: "error"; message: string };

export type Destination =
  | { type: "nickname"; value: string }
  | { type: "pubkey"; value: string };

const PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function parseCommand(text: string): Intent {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return { kind: "unknown", raw: trimmed };
  }

  const [cmdRaw, ...rest] = trimmed.slice(1).split(/\s+/);
  const cmd = cmdRaw?.toLowerCase();

  switch (cmd) {
    case "start":
      return { kind: "start" };
    case "help":
      return { kind: "help" };
    case "balance":
      return { kind: "balance" };
    case "link":
      return { kind: "link" };
    case "contacts":
      return { kind: "contacts" };
    case "addcontact":
      return parseAddContact(rest);
    case "pay":
      return parsePay(rest);
    default:
      return { kind: "unknown", raw: trimmed };
  }
}

function parsePay(args: string[]): Intent {
  // Aceita: "/pay 500 USDC to @joao memo "rent april""
  //         "/pay 100 to GxQs1...x9"
  //         "/pay 50 USDC @joao"
  if (args.length < 2) {
    return {
      kind: "error",
      message: 'Usage: /pay <amount> <token> <to|para> <@nickname|pubkey> [memo "text"]',
    };
  }

  const amountStr = args[0]!;
  const amount = Number(amountStr.replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { kind: "error", message: `Invalid amount: ${amountStr}` };
  }

  // Token (default USDC)
  let i = 1;
  let token: "USDC" | "SOL" = "USDC";
  if (args[i] && /^(usdc|sol)$/i.test(args[i]!)) {
    token = args[i]!.toUpperCase() as "USDC" | "SOL";
    i++;
  }

  // pular "para" / "to" / "->"
  if (args[i] && /^(para|to|->|→)$/i.test(args[i]!)) {
    i++;
  }

  const destRaw = args[i];
  if (!destRaw) {
    return { kind: "error", message: "Missing recipient (@nickname or pubkey)" };
  }
  i++;

  let destination: Destination;
  if (destRaw.startsWith("@")) {
    destination = { type: "nickname", value: destRaw.slice(1).toLowerCase() };
  } else if (PUBKEY_RE.test(destRaw)) {
    try {
      new PublicKey(destRaw); // valida checksum
      destination = { type: "pubkey", value: destRaw };
    } catch {
      return { kind: "error", message: `Invalid pubkey: ${destRaw}` };
    }
  } else {
    // tenta como nickname sem @
    destination = { type: "nickname", value: destRaw.toLowerCase() };
  }

  // memo opcional
  let memo: string | undefined;
  if (args[i] && args[i]!.toLowerCase() === "memo") {
    i++;
    memo = args.slice(i).join(" ").replace(/^"(.*)"$/, "$1");
  } else if (args.length > i) {
    // restante = memo informal
    memo = args.slice(i).join(" ");
  }

  return { kind: "pay", amount, token, destination, memo };
}

function parseAddContact(args: string[]): Intent {
  if (args.length < 2) {
    return { kind: "error", message: "Usage: /addcontact <nickname> <pubkey>" };
  }
  const nickname = args[0]!.replace(/^@/, "").toLowerCase();
  const pubkey = args[1]!;
  if (!PUBKEY_RE.test(pubkey)) {
    return { kind: "error", message: `Invalid pubkey: ${pubkey}` };
  }
  return { kind: "addContact", nickname, pubkey };
}
