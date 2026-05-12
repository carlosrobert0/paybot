import Link from "next/link";

const TELEGRAM_URL = process.env.NEXT_PUBLIC_TELEGRAM_BOT_URL ?? "#";
const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL ?? "#";
const DEMO_VIDEO_URL = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL ?? "#";

export default function HomePage() {
  return (
    <main className="container">
      <header className="hero">
        <div className="badge">Solana Frontier 2026 · Public Goods</div>
        <h1>
          DAO payroll,<br />
          <span className="grad">in a chat.</span>
        </h1>
        <p className="lead">
          Squads multisig — but you approve from Telegram, on your phone.
          Self-custody. Phantom signs. The bot never touches your keys.
        </p>
        <div className="cta-row">
          <Link href={TELEGRAM_URL} className="cta cta-primary">
            Open the bot →
          </Link>
          <Link href={GITHUB_URL} className="cta cta-secondary">
            Code on GitHub
          </Link>
          <Link href={DEMO_VIDEO_URL} className="cta cta-secondary">
            Watch 3-min demo
          </Link>
        </div>
      </header>

      <section className="how">
        <h2>How it works</h2>
        <div className="steps">
          <Step n={1} title="Link your wallet">
            <code>/link</code> opens a page. Connect Phantom. Sign one
            message. Done — no SOL spent.
          </Step>
          <Step n={2} title="Propose a payment">
            Type <code>/pay 500 USDC to @joao</code>. Bot opens a Squads
            proposal on-chain.
          </Step>
          <Step n={3} title="Co-signers approve from chat">
            Each signer gets a message with ✅/❌ buttons. Tap → Phantom mobile
            opens → sign → broadcast.
          </Step>
          <Step n={4} title="Auto-execute at threshold">
            When the multisig threshold is met, PayBot executes the transfer.
            Receipt with Solscan link drops in chat.
          </Step>
        </div>
      </section>

      <section className="why">
        <h2>Why now</h2>
        <ul>
          <li>
            <b>$600M+</b> in Squads multisigs. Approving needs the desktop
            app — payroll cycles drag for days.
          </li>
          <li>
            Crypto-native teams pay contractors in USDC every week.
            Bottleneck isn&apos;t the money — it&apos;s the multi-sig UX.
          </li>
          <li>
            Squads v4 SDK is stable. Solana Pay sign-tx is native in Phantom
            mobile. The pieces clicked together — we just put them on rails.
          </li>
        </ul>
      </section>

      <section className="trust">
        <h2>Self-custody, by construction</h2>
        <p>
          PayBot is a Squads member with <b>Proposer + Executor</b> permissions
          only — never Voter. It can <i>propose</i> a payment and <i>execute</i>{" "}
          one that signers approved, but it cannot vote on its own. Every
          approval is a transaction you sign in Phantom; we pre-build it and
          sponsor the network fee. Mathematically, the bot cannot move funds
          without your signature.
        </p>
      </section>

      <section className="trust">
        <h2>What&apos;s under the hood</h2>
        <ul>
          <li>
            <b>Squads Protocol v4</b> — formally verified multisig on Solana
          </li>
          <li>
            <b>Solana Pay sign-tx</b> spec — Phantom mobile signs, broadcasts
            from the device
          </li>
          <li>
            <b>Channel-agnostic core</b> — Telegram today, WhatsApp / Discord
            drop-in
          </li>
          <li>
            <b>Open source AGPL-3.0</b> — derivative work stays open
          </li>
        </ul>
      </section>

      <footer>
        <p>
          Open source · AGPL-3.0 · Built for the{" "}
          <Link href="https://colosseum.com/frontier">
            Solana Frontier Hackathon 2026
          </Link>
        </p>
      </footer>
    </main>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <article className="step">
      <div className="step-n">{n}</div>
      <h3>{title}</h3>
      <p>{children}</p>
    </article>
  );
}
