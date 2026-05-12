/**
 * HTTP server — endpoints de Solana Pay deeplinks
 * ================================================
 * Phantom mobile abre estes endpoints quando user clica no link.
 *
 * Spec Solana Pay (transaction request):
 *   GET  /api/sign/:type/:actionId → metadata { label, icon }
 *   POST /api/sign/:type/:actionId → { transaction: "<base64>" }
 *
 * Phantom envia { account: "<pubkey do user>" } no POST body.
 */

import express from "express";
import type { Request, Response } from "express";
import type { ApprovalService } from "@paybot/core";
import type { LinkService } from "@paybot/core";

export interface ServerDeps {
  approvalService: ApprovalService;
  linkService: LinkService;
  port: number;
  appName?: string;
  iconUrl?: string;
}

export function createServer(deps: ServerDeps) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  // CORS bem permissivo pro dev — restringir em prod
  app.use((_req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    next();
  });
  app.options("*", (_req, res) => res.sendStatus(204));

  app.get("/health", (_req, res) => res.json({ ok: true }));

  // ----- Solana Pay: GET retorna metadata -----
  app.get("/api/sign/:type/:actionId", (req: Request, res: Response) => {
    res.json({
      label: deps.appName ?? "PayBot",
      icon: deps.iconUrl ?? "https://raw.githubusercontent.com/solana-labs/wallet-adapter/master/packages/wallets/phantom/logo.svg",
    });
  });

  // ----- Solana Pay: POST retorna tx serializada -----
  app.post("/api/sign/:type/:actionId", async (req: Request<{ type: string; actionId: string }>, res: Response) => {
    try {
      const { type, actionId } = req.params;
      if (type !== "approve" && type !== "reject") {
        return res.status(400).json({ error: "invalid type" });
      }
      const tx = await deps.approvalService.getSerializedTxForSigning(actionId);
      if (!tx) {
        return res.status(404).json({ error: "action not found or expired" });
      }
      res.json({
        transaction: tx,
        message: `PayBot: ${type === "approve" ? "Approve" : "Reject"} payment`,
      });
    } catch (err) {
      console.error("[server] /api/sign error:", err);
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- Hook que chamamos quando wallet broadcasta a tx -----
  app.post("/api/sign/:type/:actionId/broadcast", async (req: Request<{ type: string; actionId: string }>, res: Response) => {
    try {
      const { actionId } = req.params;
      const { signature } = req.body as { signature: string };
      if (!signature) return res.status(400).json({ error: "signature required" });
      await deps.approvalService.onSignatureReceived(actionId, signature);
      res.json({ ok: true });
    } catch (err) {
      console.error("[server] broadcast error:", err);
      res.status(500).json({ error: "internal" });
    }
  });

  // ----- Link flow (página simples web onde user assina) -----
  app.get("/link/:actionId", (req: Request<{ actionId: string }>, res: Response) => {
    res.send(linkPageHtml(req.params.actionId));
  });

  app.post("/api/link/:actionId/confirm", async (req: Request<{ actionId: string }>, res: Response) => {
    try {
      const { actionId } = req.params;
      const { channel, externalId, externalUsername, pubkey, signatureBase58, nonce } = req.body;
      const result = await deps.linkService.confirmLink({
        actionId: actionId,
        channel,
        externalId,
        externalUsername,
        pubkey,
        signatureBase58,
        nonce,
      });
      res.json(result);
    } catch (err) {
      console.error("[server] link confirm error:", err);
      res.status(500).json({ error: "internal" });
    }
  });

  return app.listen(deps.port, () => {
    console.log(`[server] listening on :${deps.port}`);
  });
}

function linkPageHtml(actionId: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PayBot — Link your wallet</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:480px;margin:40px auto;padding:24px;background:#0a0a0a;color:#fff}
  .card{background:#161616;border-radius:16px;padding:24px;border:1px solid #2a2a2a}
  h1{font-size:20px;margin:0 0 16px}
  button{background:#9945FF;color:#fff;border:0;padding:14px 20px;border-radius:10px;font-weight:600;width:100%;cursor:pointer;font-size:16px;margin-top:16px}
  button:disabled{opacity:.5}
  .small{font-size:13px;color:#999;margin-top:12px}
  .ok{color:#14F195}
  .err{color:#ff5757}
</style>
</head>
<body>
  <div class="card">
    <h1>🔗 Link your wallet to PayBot</h1>
    <p class="small">You'll sign a message — no SOL spent, this isn't a transaction.</p>
    <button id="connect">Connect Phantom</button>
    <p id="status" class="small"></p>
  </div>
<script type="module">
  const actionId = ${JSON.stringify(actionId)};
  const params = new URLSearchParams(location.search);
  const channel = params.get("ch");
  const externalId = params.get("u");
  const status = document.getElementById("status");

  // base58 encoder (Bitcoin alphabet). Small, dependency-free.
  function b58encode(bytes) {
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = 0n;
    for (const b of bytes) n = (n << 8n) + BigInt(b);
    let out = "";
    while (n > 0n) { out = A[Number(n % 58n)] + out; n /= 58n; }
    for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
    return out;
  }

  document.getElementById("connect").onclick = async () => {
    if (!window.solana?.isPhantom) { status.innerHTML = '<span class="err">Please install Phantom.</span>'; return; }
    try {
      await window.solana.connect();
      const pubkey = window.solana.publicKey.toString();
      const nonce = "PayBot-link-" + Math.random().toString(36).slice(2,10) + "-" + Date.now();
      const encoded = new TextEncoder().encode(nonce);
      const { signature } = await window.solana.signMessage(encoded, "utf8");
      const sigB58 = b58encode(signature);
      const r = await fetch("/api/link/" + actionId + "/confirm", {
        method: "POST", headers: {"content-type":"application/json"},
        body: JSON.stringify({ actionId, channel, externalId, pubkey, signatureBase58: sigB58, nonce })
      });
      const j = await r.json();
      if (j.ok) status.innerHTML = '<span class="ok">✓ Linked! You can return to Telegram.</span>';
      else status.innerHTML = '<span class="err">' + j.error + '</span>';
    } catch (e) { status.innerHTML = '<span class="err">' + e.message + '</span>'; }
  };
</script>
</body></html>`;
}
