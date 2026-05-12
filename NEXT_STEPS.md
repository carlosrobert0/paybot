# Próximos passos — só você pode fazer

Tudo o que era código eu já fiz e validei (typecheck passa em todos os 7 pacotes).
Agora preciso de você pra cada item abaixo, em ordem. Tempo total estimado: **45-60 min** se nada der errado.

> **Quando travar em qualquer passo, me avise** — destravamos juntos.

---

## 1. Instalar pnpm e dependências (5 min)

Você já está usando yarn por engano. Instalar pnpm:

```bash
npm install -g pnpm@9.12.3
cd D:\paybot
pnpm install
```

✅ Critério: termina sem erro grave (warnings de bigint-buffer são normais).

---

## 2. Criar bot no Telegram (3 min)

1. Abre o Telegram
2. Manda mensagem pra [@BotFather](https://t.me/BotFather)
3. `/newbot` → escolhe um nome (ex: "PayBot Demo") e username único (ex: `paybot_solana_demo_bot`)
4. **Copia o token** que ele te dá

✅ Vai pro `.env` em `TELEGRAM_BOT_TOKEN=...`

---

## 3. Criar projeto Supabase (5 min)

1. Cria conta grátis em [supabase.com](https://supabase.com)
2. New Project → escolhe nome e senha (anota a senha)
3. Espera ~2min provisionar
4. **Project Settings → API** → copia:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`
   - `anon` public → `SUPABASE_ANON_KEY`

5. **SQL Editor** → cola o conteúdo de [`packages/db/src/schema.sql`](packages/db/src/schema.sql) → Run

✅ Critério: 8 tabelas criadas (daos, members, channel_links, contacts, payments, payment_messages, pending_actions, audit_log).

---

## 4. Gerar fee-payer wallet (3 min)

Precisa do CLI da Solana instalado. Se não tem:
```bash
sh -c "$(curl -sSfL https://release.solana.com/stable/install)"
```

```bash
cd D:\paybot
solana-keygen new --outfile ./fee-payer.json --no-bip39-passphrase
solana airdrop 2 $(solana-keygen pubkey ./fee-payer.json) --url devnet
solana balance $(solana-keygen pubkey ./fee-payer.json) --url devnet
```

Pega o conteúdo de `fee-payer.json` (é um array tipo `[1,2,3,...,64,65]`) e cola TUDO no `.env`:
```
FEE_PAYER_SECRET_KEY=[12,34,56,...]
```

✅ Critério: `solana balance` retorna ≥ 1.5 SOL.

> ⚠️ Se airdrop falhar (rate limit), tenta https://faucet.solana.com/ ou espera 5min e repete.

---

## 5. Criar multisig Squads no devnet (10 min)

1. Abre [devnet.squads.so](https://devnet.squads.so/) no Chrome com Phantom (devnet ativado nas configs do Phantom!)
2. Conecta tua wallet pessoal (a que vai ser SIGNATÁRIO — não o fee-payer)
3. Cria **um novo Squad multisig 2-de-3**
4. Adiciona membros:
   - Tua wallet pessoal — permissão **All** (Voter)
   - Outra wallet de teste sua — permissão **All** (Voter)
   - **Pubkey do fee-payer** — permissão **Custom: Proposer + Executor** (sem Voter!) ⚠️ crítico
5. **Copia o multisig PDA** (visível no topo da página, base58)
6. Cola em `.env`: `DEMO_MULTISIG_PDA=...`

✅ Critério: você consegue ver o vault PDA no Squads dashboard.

> ⚠️ Pra ter "outra wallet de teste", crie uma 2ª conta no Phantom mobile + 1ª conta no Phantom desktop = 2 wallets distintas. Mande pra cada uma 1 SOL devnet pra elas conseguirem assinar.

---

## 6. Fundar o vault com USDC devnet (3 min)

1. Pega o **vault PDA** (Squads UI mostra, ou roda `pnpm test:squads` que mostra também)
2. Vai em [spl-token-faucet.com](https://spl-token-faucet.com/?token-name=USDC-Dev)
3. Cola o vault PDA → mint 1000 USDC devnet
4. (Conferir no Squads UI: vault deve mostrar 1000 USDC)

✅ Critério: `/balance` no bot vai mostrar 1000 USDC.

---

## 7. Smoke test do Solana (2 min)

```bash
cp .env.example .env
# editar .env com tudo do passo 2-6
pnpm test:squads
```

Deve sair algo tipo:
```
✓ RPC: https://api.devnet.solana.com
✓ Fee payer: Abc...xyz
✓ Fee payer balance: 1.99 SOL
📡 Reading multisig...
✓ Threshold: 2
✓ Members: 3
  [0] ... perms=7
  [1] ... perms=7
  [2] ... perms=5    ← fee-payer com perms 5 (Proposer+Executor)
✓ Vault PDA: ...
✓ Built USDC transfer ix
✅ All checks passed.
```

✅ Critério: vê esse `✓ All checks passed`. Se a permissão do fee-payer não for `5`, volte pro Squads UI e ajuste.

---

## 8. Bootstrap da DAO no DB (1 min)

```bash
pnpm bootstrap "Demo DAO" "Maria:<pubkey-da-maria>" "Joao:<pubkey-do-joao>"
```

(Os nomes são opcionais — sem eles, fica `display_name=null`.)

✅ Critério: imprime `✅ Bootstrap complete. DAO ID: <uuid>`. Confere no Supabase: tabela `daos` tem 1 row, `members` tem 3.

---

## 9. Rodar o bot localmente + ngrok (5 min)

Precisa de ngrok pra Phantom mobile abrir os deeplinks:
```bash
# baixa em https://ngrok.com/download (free tier)
ngrok http 3000
```

Pega a URL `https://abc-123.ngrok-free.app` e cola em `.env`:
```
APP_BASE_URL=https://abc-123.ngrok-free.app
```

Em outro terminal:
```bash
pnpm dev:telegram
```

Deve aparecer:
```
[server] listening on :3000
[telegram] bot started (long polling)
```

✅ Critério: manda `/start` pro bot no Telegram. Recebe a mensagem de boas-vindas.

---

## 10. Teste end-to-end manual (10 min)

Esse é o **caminho do demo video**, então rode 2x até ficar fluido:

1. **No Telegram, conta A (Maria):** `/link` → clica no link → conecta Phantom → assina nonce → "✓ Linked!"
2. **`/balance`** → vê os 1000 USDC do vault
3. **`/addcontact joao <pubkey-do-joao>`** → contato salvo
4. **No Telegram, conta B (Joao):** `/link` (do segundo telefone/conta) → liga a wallet 2
5. **Conta A:** `/pay 50 USDC to @joao`
6. **Conta A recebe DOIS mensagens em sequência** (~5s entre):
   - "✅ Proposal created!"
   - "💸 New payment proposal... [✅ Approve] [❌ Reject]"

   Em multisig 2-de-2, o proposer tb precisa votar. Tap `✅ Approve` → assina no Phantom.
7. **Conta B recebe** mensagem com botões → tap `✅ Approve` → assina no Phantom mobile
8. **Espera ~5-10 segundos** (poll do bot detecta + executa) — durante a demo, narra: "the bot detects the threshold is met, executes..."
9. **As duas mensagens originais (conta A e B) são editadas** pra `✅ Payment executed! 🔗 View on-chain`
10. **Clica no link** → Solscan abre, mostra a tx executada onchain

✅ Critério: o fluxo inteiro funciona. Se travou em algum ponto, anota qual e me chama — pode ser bug que escapou.

> 💡 **Por que o lag de 5-10s?** Phantom mobile não chama callback nosso após broadcastar. O bot precisa pollar o estado da proposal onchain a cada 5s. Pra demo, isso vira parte da narrativa ("the bot detects..."). Pra reduzir: setar `PAYBOT_POLL_INTERVAL_MS=2000` no `.env` (poll a cada 2s). Não vai abaixo disso pra não estourar rate limit do RPC.

---

## 11. Deploy (opcional mas recomendado pro demo) (15 min)

Pra juízes testarem:

- **Bot**: deploy em [Railway](https://railway.app) — conecta GitHub repo, escolhe `apps/bot-telegram`, seta env vars idem `.env` mas com `APP_BASE_URL` da Railway
- **Landing**: deploy em [Vercel](https://vercel.com) — `apps/landing`, sem env vars necessárias (defaults `#` nos links). Define `NEXT_PUBLIC_TELEGRAM_BOT_URL`, `NEXT_PUBLIC_GITHUB_URL`, `NEXT_PUBLIC_DEMO_VIDEO_URL`.

✅ Critério: bot vivo + landing vivo, URLs prontos pra colocar na submissão Colosseum.

---

## 12. Gravar demo video (30-60 min)

Roteiro completo em [`docs/DEMO_VIDEO_SCRIPT.md`](docs/DEMO_VIDEO_SCRIPT.md). Pratica 1-2x antes de gravar.

Ferramentas:
- Loom (mais fácil) ou OBS (mais controle)
- iPhone/Android com Phantom mobile + USB conectado pra screen mirroring (QuickTime no Mac, scrcpy no Windows)
- Voiceover em PT ou EN — ambas as versões estão no roteiro

Suba em YouTube como "Unlisted" — link vai pra submissão.

---

## 13. Submeter no Colosseum (15 min)

Usa o pitch pronto em [`docs/SUBMISSION.md`](docs/SUBMISSION.md). Anexa:
- Link do vídeo
- Link do GitHub
- Link da landing
- Link do bot Telegram
- Tracks: **Public Goods** + **Main**

Deadline: **11/05/2026 23:59 PDT** (= 12/05 03:59 BRT)

---

## Se algo quebrar

| Sintoma | Causa provável | Fix |
|---|---|---|
| `pnpm install` erro `bigint-buffer` | Esperado, fallback JS roda | Ignora |
| `/link` página não conecta Phantom | Phantom não está em devnet | Settings → Developer Settings → Default network = devnet |
| `pnpm test:squads` retorna `Multisig.fromAccountAddress: account does not exist` | Pubkey errado em DEMO_MULTISIG_PDA | Confere no Squads UI |
| `/pay` retorna `Falha ao criar proposta onchain` | Fee-payer sem permissão Proposer no Squads | Reabre Squads UI, edita member, perm = Proposer + Executor |
| Phantom mobile não abre o deeplink `solana:` | URL do ngrok mudou ou APP_BASE_URL não é HTTPS | ngrok dá HTTPS automático, atualiza .env e reinicia bot |
| Botão "Aprovar" não faz nada | callback_query mute ou bot crashou | Vê `pnpm dev:telegram` logs |

---

## TL;DR

```
1. pnpm install
2. @BotFather → token
3. Supabase project → URL + keys + roda schema.sql
4. solana-keygen → fee-payer + airdrop
5. Squads UI devnet → multisig 2-de-3 com fee-payer = Proposer+Executor
6. spl-token-faucet → 1000 USDC pro vault
7. .env preenchido + pnpm test:squads = ✅
8. pnpm bootstrap "Demo DAO"
9. ngrok + pnpm dev:telegram
10. /link, /balance, /pay end-to-end no Telegram
11. (opcional) Deploy bot + landing
12. Gravar demo
13. Submeter
```
