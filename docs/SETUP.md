# PayBot — Setup tutorial (passo a passo)

> Tempo estimado: 30-45 minutos da primeira vez.
> Pré-requisito: Node 20+, pnpm 9+ instalados.

Se algo travar, leia a seção [Troubleshooting](#troubleshooting) no fim.

---

## 1. Instalar dependências

```bash
cd paybot
pnpm install
```

Se der erro de versão do Node, instale via [nvm](https://github.com/nvm-sh/nvm) ou [volta](https://volta.sh):
```bash
nvm install 20
nvm use 20
```

## 2. Criar projeto Supabase

1. Vá em [supabase.com](https://supabase.com) → **New project**
2. Escolha qualquer região (sa-east-1 se quiser proximidade pro Brasil)
3. Anote:
   - `Project URL` (formato `https://xxxxx.supabase.co`)
   - `service_role` key (em **Settings → API**, NÃO use a `anon`)
4. Em **SQL Editor → New query**, cole o conteúdo de `packages/db/src/schema.sql` e clique **Run**.
5. Confira em **Table Editor** — você deve ver: `daos`, `members`, `channel_links`, `contacts`, `payments`, `payment_messages`, `pending_actions`, `audit_log`.

## 3. Gerar fee-payer wallet (Solana devnet)

A fee-payer paga as fees onchain. **Não armazena fundos do usuário** — só uns SOL pra cobrir taxas.

```bash
# Instalar Solana CLI se não tiver:
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"

# Gerar a chave:
solana-keygen new --outfile ./fee-payer.json --no-bip39-passphrase

# Ver o pubkey:
solana-keygen pubkey ./fee-payer.json

# Trocar pra devnet e fazer airdrop:
solana config set --url devnet
solana airdrop 2 $(solana-keygen pubkey ./fee-payer.json)

# Ver o secret key como JSON array (vai pro .env):
cat ./fee-payer.json
# Output: [123,45,67,...] — cole isso em FEE_PAYER_SECRET_KEY no .env
```

⚠️ **NÃO** comite `fee-payer.json` (já está no `.gitignore`).

## 4. Criar multisig Squads no devnet

1. Vá em [devnet.v4.squads.so](https://devnet.v4.squads.so/)
2. Conecte sua Phantom (modo devnet — alterne em Settings → Developer Mode)
3. **Create Squad** → adicione members:
   - **Você (Phantom principal)** → Permissions: **All** (Proposer + Voter + Executor)
   - **Outra wallet sua** (criar uma segunda Phantom ou usar Backpack) → Permissions: **All**
   - **Fee-payer pubkey** (do passo 3) → Permissions: **Executor** only
4. Threshold: **2 of 3** (ou 2 of 2 se ficar só você + segunda wallet, sem o bot)
5. Anote o **Multisig Address** (vai em `DEMO_MULTISIG_PDA`)
6. Em "Transactions" → "Deposit" → mande alguns USDC devnet pro vault
   - USDC devnet faucet: [spl-token-faucet.com](https://spl-token-faucet.com/?token-name=USDC-Dev)
   - Ou mintar diretamente: `spl-token mint 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU 1000 <vault_pda>`

## 5. Criar bot no Telegram

1. No Telegram, abra [@BotFather](https://t.me/BotFather)
2. `/newbot` → escolha um nome (ex: "PayBot Devnet") e username (deve terminar em `bot`, ex: `paybot_devnet_bot`)
3. Anote o **token** (formato `123456:ABC-DEF...`)
4. **Importante:** mande `/setprivacy` no BotFather → escolha seu bot → **Disable**
   (assim o bot vê todas mensagens em grupos, não só `/comandos`)

## 6. Configurar .env

```bash
cp .env.example .env
```

Edite `.env`:

```bash
SOLANA_RPC_URL=https://api.devnet.solana.com
FEE_PAYER_SECRET_KEY=[123,45,67,...]  # conteúdo de fee-payer.json
DEMO_MULTISIG_PDA=<endereço do squad criado no passo 4>
USDC_MINT_DEVNET=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU

SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...

TELEGRAM_BOT_TOKEN=123456:ABC-DEF...

APP_BASE_URL=http://localhost:3000   # vamos trocar pra ngrok no passo 9
```

## 7. Validar Squads (Dia 1 critério de saída)

```bash
pnpm test:squads
```

Deve printar:
```
✓ RPC: https://api.devnet.solana.com
✓ Fee payer: <pubkey>
✓ Fee payer balance: 2 SOL
✓ Threshold: 2
✓ Members: 3
✓ Vault PDA: <pubkey>
✓ Built USDC transfer ix
✅ All checks passed.
```

Se aparecer ✅ — **você terminou o Dia 1**. Pode ir dormir.

Quiser ir além e testar o propose real onchain:
```bash
PROPOSE_LIVE=1 pnpm test:squads
```
Vai criar uma proposal de teste no Squads. Veja em devnet.v4.squads.so.

## 8. Inserir DAO + members no Supabase (bootstrap)

Tem que cadastrar a DAO e os members no DB **uma vez** pro bot reconhecer.

No SQL Editor do Supabase, ajuste e rode:

```sql
-- 1. Sua DAO
insert into daos (name, multisig_pda, vault_pda, threshold)
values (
  'Minha DAO Teste',
  '<DEMO_MULTISIG_PDA>',         -- mesmo do .env
  '<vault_pda do passo 4>',       -- pode ler com test-devnet.ts
  2
)
returning id;
-- copie o UUID retornado

-- 2. Members (pubkey das wallets que estão no multisig — exceto fee-payer)
insert into members (dao_id, pubkey, display_name) values
  ('<dao_uuid>', '<sua_phantom_pubkey>', 'Carlos'),
  ('<dao_uuid>', '<segunda_wallet_pubkey>', 'Co-signer 2');

-- 3. (opcional) Contato pra testar /pay
insert into contacts (dao_id, nickname, pubkey) values
  ('<dao_uuid>', 'joao', '<qualquer_pubkey_destino>');
```

## 9. Expor o servidor com ngrok

Phantom mobile precisa de URL pública pra abrir os deeplinks.

```bash
# Em outro terminal (deixa rodando):
ngrok http 3000
```

Copie a URL `https://xxxx-xxxx.ngrok-free.app` e atualize no `.env`:
```
APP_BASE_URL=https://xxxx-xxxx.ngrok-free.app
```

## 10. Rodar o bot

```bash
pnpm dev:telegram
```

Deve aparecer:
```
🚀 PayBot Telegram — booting...
[server] listening on :3000
[telegram] bot started (long polling)
```

No Telegram, abra seu bot e mande:
- `/start` → mensagem de boas vindas
- `/link` → manda link pra `<ngrok>/link/<id>`. Abra no celular, conecte Phantom, assine. Deve dizer "Vinculado!"
- `/pay 10 USDC para @joao memo "teste"` → cria proposta real onchain

## 11. (Opcional) Landing page

```bash
pnpm dev:landing
# abre http://localhost:3001
```

---

## Troubleshooting

### "FEE_PAYER_SECRET_KEY missing"
O conteúdo de `fee-payer.json` deve ser colado **inteiro** no .env, incluindo os colchetes. Sem aspas.

### "insufficient funds for rent"
Sua fee-payer ficou sem SOL devnet. Faz `solana airdrop 2 <pubkey>`. Se o faucet falhar, usa [faucet.solana.com](https://faucet.solana.com).

### Bot Telegram não responde
- Cheque se o token tá certo
- Se já rodou outra instância do bot antes, mata: long polling não permite duas conexões. Reinicia.

### Phantom abre o deeplink mas dá erro
- Verifique que `APP_BASE_URL` aponta pro ngrok https (não http)
- Phantom mobile só aceita HTTPS pra Solana Pay deeplinks
- Confirme no Phantom: Settings → Developer Settings → **Testnet Mode ON**

### `Account does not exist` ao propor
O vault não tem ATA de USDC ainda. Manda 1 USDC pro vault primeiro (cria a ATA) antes de propor.

### "@joao not found"
Você não inseriu o contato no DB (passo 8.3). Ou ele tá com outro nickname. Confira: `select * from contacts;`

---

## Checklist final

Antes de submeter no Colosseum, garanta:

- [ ] Repo público no GitHub
- [ ] README.md com link do demo video
- [ ] Demo video gravado (3 min) mostrando: link → propor → aprovar no celular → executar
- [ ] Bot rodando 24/7 em Railway/Fly/Render
- [ ] Landing page em produção (Vercel)
- [ ] Submetido no track Public Goods **e** no track principal
