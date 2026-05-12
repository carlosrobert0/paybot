# 09 — Glossário

Termos usados nos outros specs.

## Solana

**Solana** — L1 blockchain de alta performance, baseada em PoH + PoS. RPC clusters: mainnet-beta, devnet, testnet.

**Devnet** — Cluster público de teste. SOL grátis via airdrop. URL: `https://api.devnet.solana.com`. PayBot roda só aqui no MVP.

**RPC** — Endpoint HTTP/WS pra ler estado e enviar transações. Helius e QuickNode são providers populares.

**Pubkey** — Chave pública de uma wallet ou conta, base58, 32–44 chars.

**Keypair** — Par chave pública/privada (Ed25519). PayBot fee-payer é um keypair.

**SOL** — Token nativo da rede. Paga taxa de transação. 1 SOL = 10^9 lamports.

**Lamports** — Subdivisão atômica do SOL. Tx fees são em lamports.

**Account** — Toda informação onchain vive numa account. Tem owner (programa), data, lamports.

**Program** — Smart contract. Imutável (depois de deployado). Programa Squads = `SQDS4ee...`.

**Instruction** — Operação que um programa executa. Uma transaction tem uma ou mais.

**Transaction (tx)** — Conjunto de instructions assinadas, enviadas ao cluster.

**Signature (sig)** — Assinatura de uma tx, base58. Único identificador da tx no explorer.

**PDA (Program-Derived Address)** — Endereço derivado deterministicamente de seeds + programId. Não tem chave privada — só o programa pode "assinar" via `invoke_signed`.

**ATA (Associated Token Account)** — PDA padrão pra owner segurar um token SPL específico. Derivada de `(owner, mint)`.

**SPL Token** — Padrão de token fungível (e NFTs) na Solana. USDC é SPL. `@solana/spl-token` é a SDK.

**TransferChecked** — Instruction SPL que move tokens, validando o mint e decimais. Mais segura que `Transfer`.

**Mint** — Account que define um SPL token: supply, decimais, mint authority. Pubkey do mint identifica o token (USDC mainnet = `EPjF...Dt1v`).

**Decimais** — Quantos dígitos após o ponto. USDC = 6. Amount humano `500` USDC = `500_000_000` raw units.

**VersionedTransaction** — Formato moderno de tx. PayBot usa `MessageV0`. Suporta address lookup tables (não usamos).

**Blockhash** — Hash de um block recente, embutido na tx pra prevenir replays. Tem TTL ~60s.

## Squads v4

**Squads** — Programa multisig formalmente verificado em Solana. Padrão de tesouraria pra DAOs. Site: https://squads.so.

**Multisig** — Account Squads que define um grupo de members + threshold. Pubkey = `multisigPda`.

**Multisig PDA** — PDA derivado de uma seed única (ex: `createKey`) + programa Squads. Endereço único do multisig.

**Vault** — PDA derivado do multisig + vault index. **É onde os fundos ficam**. PayBot usa sempre vault index 0.

**Vault PDA** — Endereço do vault. Tokens SPL ficam no ATA dele (ATA derivado de `(vaultPda, mintPubkey)`).

**Member** — Wallet autorizada no multisig. Tem permissões em bitflags.

**Permissions** — Bitflags por member: Proposer (1), Voter (2), Executor (4). PayBot fee-payer = 1+4 = 5.

**Threshold** — Número mínimo de votos `Approve` pra proposta passar. Ex: 2-de-3 → threshold = 2.

**Transaction Index** — Counter monotônico no multisig. Cada nova proposta = `multisig.transactionIndex + 1`.

**Vault Transaction** — Account onchain que guarda a tx serializada (envelope) que vai executar quando aprovada.

**Proposal** — Account onchain que guarda o estado de votação. Status: `Draft → Active → Approved/Rejected/Cancelled → Executed`.

**vaultTransactionCreate** — Instruction que registra uma vault tx. Assinado pelo creator (member com Proposer).

**proposalCreate** — Instruction que abre votação. Assinado por qualquer member.

**proposalApprove** / **proposalReject** — Instructions de voto. Assinado pelo member votante.

**vaultTransactionExecute** — Instruction que executa a tx aprovada. Assinado por member com Executor.

**`@sqds/multisig`** — SDK TypeScript oficial, v2.x. Exporta `multisig.rpc.*` (high-level) e `multisig.instructions.*` (low-level).

## Solana Pay

**Solana Pay** — Especificação de URL `solana:` pra wallets mobile abrirem com payment requests ou transaction signing requests. Spec: https://docs.solanapay.com/spec.

**Transaction Request** — Subset do Solana Pay onde o wallet faz GET (metadata) + POST (recebe tx serializada do server pra assinar).

**sign-message** — Versão do Solana Pay onde o wallet assina uma string ASCII, não uma tx. Usado no `/link` flow.

**Deeplink** — URL que dispara um app no celular (`solana:https://...`).

**Phantom** — Wallet Solana mais popular. Mobile (iOS/Android) suporta Solana Pay nativamente.

## PayBot-specific

**Adapter** — Implementação concreta de `MessagingAdapter` pra um canal (Telegram, WhatsApp).

**Channel** — Plataforma de mensagens. Hoje: `telegram` | `whatsapp`.

**External ID** — ID do user no canal. Telegram = numérico (ex: `123456789`); WhatsApp = telefone E.164 (ex: `+5511999999999`).

**Channel link** — Row em `channel_links`. Liga `(channel, external_id) ↔ member.pubkey` via prova criptográfica.

**Action ID** — Token URL-safe gerado pra cada `pending_action`. Vai na URL do deeplink em vez de IDs sensíveis.

**Pending action** — Row em `pending_actions`. Estado de curta duração (15min TTL) que conecta um clique de botão a uma tx pré-construída.

**Fee payer** — Keypair que paga lamports da tx (SOL na rede). PayBot tem um, configurado via `FEE_PAYER_SECRET_KEY`.

**Bot member** — O fee-payer do PayBot adicionado como member do multisig com permissões Proposer + Executor (sem Voter).

**Proposer** — Member que cria a proposta. PayBot sempre.

**Voter** — Member que vota approve/reject. PayBot **nunca**. Só humanos.

**Executor** — Member que dispara `vaultTransactionExecute` quando threshold atinge. PayBot (auto-execute).

**Self-custody** — Garantia de que o usuário (não o app) controla a chave privada. Ver [07-security.md](07-security.md).

## Stack tools

**Telegraf** — Lib Telegram Bot API pra Node. Apps usam v4.

**Evolution API** — API HTTP pra WhatsApp via Baileys. Self-hostada.

**Supabase** — Postgres + Auth + Realtime hosted. Free tier: 500MB DB, suficiente.

**pnpm workspace** — Monorepo pelo pnpm. `pnpm-workspace.yaml` lista packages.

**ngrok** — Túnel HTTP público pro localhost. Necessário no dev pra Phantom mobile abrir os deeplinks.

**Helius** — RPC provider Solana premium. Free tier dá webhooks de account changes.

## Hackathon

**Colosseum** — Org que organiza os hackathons Solana. Site: https://colosseum.com.

**Solana Frontier** — Hackathon 2026 (06/04 a 11/05). $30k Grand Champion + $10k×20 + tracks especiais.

**Public Goods track** — Track separado, $10k pro projeto open-source mais completo. PayBot é AGPL-3.0 = elegível.

**Acelerador Colosseum** — Programa pos-hackathon, $250k pre-seed pra 10+ startups. Entrevistas com vencedores.

**Submissão** — Repo + landing + 3min demo video, formulário Colosseum.
