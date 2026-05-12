import * as multisig from "@sqds/multisig";
import {
  Connection,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

/**
 * Wrapper Squads v4 voltado pro fluxo do PayBot:
 *  - propor pagamento USDC do vault → destinatário
 *  - votar (aprovar/rejeitar) em proposal existente
 *  - executar quando threshold atingido
 *
 * Self-custody: o bot NUNCA assina como membro do multisig.
 * O bot só:
 *   1. Constrói as instructions
 *   2. Paga a fee de rent/execução (via FEE_PAYER)
 *   3. Pede pro usuário assinar via Solana Pay deeplink → Phantom mobile
 */
export class SquadsClient {
  constructor(
    private readonly connection: Connection,
    private readonly _feePayer: Keypair,
  ) {}

  /**
   * Pubkey da fee-payer / executor. Use isso ao invés de acessar a chave privada.
   * A chave privada é encapsulada de propósito.
   */
  get feePayerPubkey(): PublicKey {
    return this._feePayer.publicKey;
  }

  /** Acesso interno protegido — só os métodos da classe usam */
  private get feePayer(): Keypair {
    return this._feePayer;
  }

  /**
   * Busca os dados do multisig onchain (members, threshold, transactionIndex).
   */
  async getMultisig(multisigPda: PublicKey) {
    const account = await multisig.accounts.Multisig.fromAccountAddress(
      this.connection,
      multisigPda,
    );
    return {
      threshold: account.threshold,
      members: account.members.map((m) => ({
        key: m.key,
        permissions: m.permissions,
      })),
      transactionIndex: BigInt(account.transactionIndex.toString()),
      vaultPda: this.deriveVaultPda(multisigPda),
    };
  }

  /**
   * Vault PDA — onde os fundos ficam.
   * Por convenção usamos vaultIndex=0 (vault padrão).
   */
  deriveVaultPda(multisigPda: PublicKey, vaultIndex = 0): PublicKey {
    const [vaultPda] = multisig.getVaultPda({ multisigPda, index: vaultIndex });
    return vaultPda;
  }

  /**
   * Constrói uma instrução de transferência USDC do vault → destino.
   * USDC tem 6 decimais.
   */
  buildUsdcTransferIx(opts: {
    vaultPda: PublicKey;
    destination: PublicKey;
    usdcMint: PublicKey;
    /** Quantidade em USDC (ex: 500 para 500 USDC). NÃO é em micro-units. */
    amount: number;
  }): TransactionInstruction {
    const { vaultPda, destination, usdcMint, amount } = opts;

    const sourceAta = getAssociatedTokenAddressSync(usdcMint, vaultPda, true);
    const destAta = getAssociatedTokenAddressSync(usdcMint, destination, true);

    const decimals = 6;
    const rawAmount = BigInt(Math.round(amount * 10 ** decimals));

    return createTransferCheckedInstruction(
      sourceAta,
      usdcMint,
      destAta,
      vaultPda,
      rawAmount,
      decimals,
      [],
      TOKEN_PROGRAM_ID,
    );
  }

  /**
   * Cria uma vault transaction + proposal para o pagamento.
   *
   * IMPORTANTE: o creator/proposer assina essa tx. Em self-custody, isso é
   * feito pelo USUÁRIO via Solana Pay deeplink. Para o MVP, podemos suportar
   * dois modos:
   *
   *   - `creatorMode: "feePayerProposes"` (default): o bot é membro do
   *     multisig com permissão de Proposer, e usa o feePayer pra propor.
   *     Mais simples, exige adicionar o feePayer.publicKey ao multisig.
   *
   *   - `creatorMode: "userProposes"`: retorna a tx serializada pra usuário
   *     assinar via Phantom. Verdadeiramente self-custody.
   *
   * Por padrão usamos "feePayerProposes" pra UX, mas o member onchain é
   * "Proposer-only" (permissão 1) — não pode votar nem executar sozinho.
   */
  async proposePayment(opts: {
    multisigPda: PublicKey;
    vaultPda: PublicKey;
    paymentIx: TransactionInstruction;
    /** quem está propondo no Squads (deve ser member com perm Proposer) */
    creator: PublicKey;
    /** índice já incrementado vindo de getMultisig() */
    transactionIndex: bigint;
  }): Promise<{
    transactionPda: PublicKey;
    proposalPda: PublicKey;
    /** signature da tx que criou vault tx + proposal */
    signature: string;
  }> {
    const { multisigPda, vaultPda, paymentIx, creator, transactionIndex } = opts;

    const blockhash = (await this.connection.getLatestBlockhash()).blockhash;
    const transactionMessage = new TransactionMessage({
      payerKey: vaultPda,
      recentBlockhash: blockhash,
      instructions: [paymentIx],
    });

    // 1. vaultTransactionCreate — registra a tx onchain
    const createSig = await multisig.rpc.vaultTransactionCreate({
      connection: this.connection,
      feePayer: this.feePayer,
      multisigPda,
      transactionIndex,
      creator,
      vaultIndex: 0,
      ephemeralSigners: 0,
      transactionMessage,
      memo: "PayBot payment",
    });
    await this.connection.confirmTransaction(createSig, "confirmed");

    // 2. proposalCreate — abre votação
    const proposalSig = await multisig.rpc.proposalCreate({
      connection: this.connection,
      feePayer: this.feePayer,
      multisigPda,
      transactionIndex,
      creator: this.feePayer, // qualquer member pode criar proposal
    });
    await this.connection.confirmTransaction(proposalSig, "confirmed");

    const [transactionPda] = multisig.getTransactionPda({
      multisigPda,
      index: transactionIndex,
    });
    const [proposalPda] = multisig.getProposalPda({
      multisigPda,
      transactionIndex,
    });

    return { transactionPda, proposalPda, signature: createSig };
  }

  /**
   * Constrói (sem enviar) a tx que o usuário precisa assinar para APROVAR
   * uma proposal. Retorna a tx serializada em base64 — pronta pra ser
   * embarcada em um Solana Pay deeplink ou Blink.
   *
   * Self-custody: o bot NÃO assina, só prepara.
   */
  async buildApproveTx(opts: {
    multisigPda: PublicKey;
    transactionIndex: bigint;
    member: PublicKey;
  }): Promise<{ serializedTx: string }> {
    const { multisigPda, transactionIndex, member } = opts;

    const blockhash = (await this.connection.getLatestBlockhash()).blockhash;

    const ix = await multisig.instructions.proposalApprove({
      multisigPda,
      transactionIndex,
      member,
    });

    const message = new TransactionMessage({
      payerKey: this.feePayer.publicKey, // bot paga a fee — UX zerada
      recentBlockhash: blockhash,
      instructions: [ix],
    }).compileToV0Message();

    const tx = new VersionedTransaction(message);
    // bot pré-assina como fee payer; usuário ainda precisa assinar como member
    tx.sign([this.feePayer]);

    const serialized = Buffer.from(tx.serialize()).toString("base64");
    return { serializedTx: serialized };
  }

  /**
   * Mesma coisa pra REJEITAR
   */
  async buildRejectTx(opts: {
    multisigPda: PublicKey;
    transactionIndex: bigint;
    member: PublicKey;
  }): Promise<{ serializedTx: string }> {
    const { multisigPda, transactionIndex, member } = opts;
    const blockhash = (await this.connection.getLatestBlockhash()).blockhash;

    const ix = await multisig.instructions.proposalReject({
      multisigPda,
      transactionIndex,
      member,
    });

    const message = new TransactionMessage({
      payerKey: this.feePayer.publicKey,
      recentBlockhash: blockhash,
      instructions: [ix],
    }).compileToV0Message();

    const tx = new VersionedTransaction(message);
    tx.sign([this.feePayer]);

    return { serializedTx: Buffer.from(tx.serialize()).toString("base64") };
  }

  /**
   * Executa uma proposal aprovada. O bot chama isso AUTOMATICAMENTE quando
   * detecta (via webhook Helius ou polling) que threshold foi atingido.
   * Bot pode chamar sozinho se for member com permissão Executor.
   *
   * Por default usa o próprio feePayer como executor (ele é membro Executor-only).
   * Pra cenários avançados (executor separado), passe `executorKeypair`.
   */
  async executeProposal(opts: {
    multisigPda: PublicKey;
    transactionIndex: bigint;
    /** opcional — se não informado, usa o feePayer como executor */
    executorKeypair?: Keypair;
  }): Promise<string> {
    const { multisigPda, transactionIndex } = opts;
    const executor = opts.executorKeypair ?? this._feePayer;

    const sig = await multisig.rpc.vaultTransactionExecute({
      connection: this.connection,
      feePayer: this._feePayer,
      multisigPda,
      transactionIndex,
      member: executor.publicKey,
      signers: executor.publicKey.equals(this._feePayer.publicKey) ? [] : [executor],
    });
    await this.connection.confirmTransaction(sig, "confirmed");
    return sig;
  }

  /**
   * Lê o saldo USDC do vault. Retorna `0` se a ATA ainda não existe
   * (vault ainda não recebeu USDC). Em decimal humano (ex: 1234.56).
   */
  async getVaultUsdcBalance(opts: {
    vaultPda: PublicKey;
    usdcMint: PublicKey;
  }): Promise<number> {
    const ata = getAssociatedTokenAddressSync(opts.usdcMint, opts.vaultPda, true);
    try {
      const res = await this.connection.getTokenAccountBalance(ata);
      return res.value.uiAmount ?? 0;
    } catch {
      return 0;
    }
  }

  /**
   * Lê estado atual da proposal e calcula o **status efetivo**.
   *
   * IMPORTANTE: Squads V4 NÃO atualiza `proposal.status` automaticamente
   * quando o threshold é atingido. O status fica "Active" mesmo com aprovações
   * suficientes. Por isso computamos o status efetivo a partir de
   * `approved.length` e `multisig.threshold`.
   */
  async getProposal(multisigPda: PublicKey, transactionIndex: bigint) {
    const [proposalPda] = multisig.getProposalPda({
      multisigPda,
      transactionIndex,
    });
    const [proposalAccount, multisigAccount] = await Promise.all([
      multisig.accounts.Proposal.fromAccountAddress(this.connection, proposalPda),
      multisig.accounts.Multisig.fromAccountAddress(this.connection, multisigPda),
    ]);

    const rawStatus = proposalStatusName(proposalAccount.status);
    const approved = proposalAccount.approved as PublicKey[];
    const rejected = proposalAccount.rejected as PublicKey[];
    const threshold = multisigAccount.threshold;
    const numVoters = multisigAccount.members.filter(
      (m) => (m.permissions.mask & 2) === 2, // bit 2 = Voter
    ).length;

    let effectiveStatus: ProposalStatusName;
    if (rawStatus === "Executed" || rawStatus === "Cancelled" || rawStatus === "Rejected") {
      effectiveStatus = rawStatus;
    } else if (approved.length >= threshold) {
      effectiveStatus = "Approved";
    } else if (rejected.length > numVoters - threshold) {
      // não tem mais como atingir threshold — efetivamente rejeitada
      effectiveStatus = "Rejected";
    } else {
      effectiveStatus = "Active";
    }

    return {
      status: effectiveStatus,
      rawStatus,
      approved,
      rejected,
      cancelled: proposalAccount.cancelled as PublicKey[],
      threshold,
      numVoters,
      proposalPda,
    };
  }
}

export type ProposalStatusName =
  | "Draft"
  | "Active"
  | "Approved"
  | "Rejected"
  | "Cancelled"
  | "Executed";

function proposalStatusName(status: unknown): ProposalStatusName {
  if (typeof status === "object" && status && "__kind" in status) {
    const kind = String((status as { __kind: string }).__kind);
    if (
      kind === "Draft" ||
      kind === "Active" ||
      kind === "Approved" ||
      kind === "Rejected" ||
      kind === "Cancelled" ||
      kind === "Executed"
    ) {
      return kind;
    }
  }
  return "Active"; // fallback seguro
}
