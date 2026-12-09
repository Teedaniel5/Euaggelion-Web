import Link from "next/link";
import { Logo } from "@/components/Logo";

const features = [
  { title: "AI Strategy Marketplace", body: "Ten fully-specified trading strategies - trend, scalping, SMC, confluence AI and more - with transparent entry, exit and risk rules. Activate one and the AI loads its entire rulebook.", icon: "M4 6h16M4 12h10M4 18h7" },
  { title: "Euaggelion AI Assistant", body: "A conversational trading agent that analyses live markets through your strategy, proposes trades, explains every decision and never invents prices or balances.", icon: "M12 3a6 6 0 016 6v3a6 6 0 01-12 0V9a6 6 0 016-6zM9 21h6" },
  { title: "Deriv MT5 Connectivity", body: "Connect MT5 accounts with encrypted-at-rest credentials. Live balance, equity, margin and sync status - demo and real accounts clearly separated.", icon: "M13 2 L3 14 h7 l-1 8 10-12 h-7 z" },
  { title: "Deterministic Risk Engine", body: "Per-trade risk, daily loss caps, drawdown guards, session windows, emergency stop. The AI cannot bypass a single limit - every order passes the same validation gate.", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" },
  { title: "Backtesting Centre", body: "Run any strategy over real historical candles and review win rate, profit factor, drawdown and the full equity curve - clearly labelled as simulation, never as live performance.", icon: "M3 3v18h18M7 14l4-4 3 3 5-6" },
  { title: "Three Operating Modes", body: "Analysis-only, semi-automatic approvals, or fully automatic within hard risk limits - full automation requires your explicit confirmation, in writing, on your account.", icon: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" },
];

export default function LandingPage() {
  return (
    <main className="mx-auto max-w-7xl px-6">
      <header className="flex items-center justify-between py-6">
        <Logo />
        <nav className="hidden items-center gap-8 text-sm text-slate-400 md:flex">
          <a href="#features" className="hover:text-white">Platform</a>
          <a href="#modes" className="hover:text-white">Automation</a>
          <a href="#journey" className="hover:text-white">How it works</a>
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/login" className="btn-ghost">Sign in</Link>
          <Link href="/register" className="btn-primary">Start free trial</Link>
        </div>
      </header>

      <section className="grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24">
        <div className="animate-fade-up">
          <div className="badge mb-6 bg-gold-500/10 text-gold-300 ring-1 ring-gold-500/30">
            <span className="h-1.5 w-1.5 rounded-full bg-gold-400 animate-pulse-soft" /> AI Trading Terminal
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight text-white sm:text-5xl lg:text-6xl">
            Your MT5 account.<br />
            Your strategy.<br />
            <span className="bg-gradient-to-r from-gold-300 to-gold-500 bg-clip-text text-transparent">An AI that trades it with discipline.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-slate-400">
            Euaggelion AI connects to your Deriv MT5 account, learns the strategy you select, watches the markets through that
            strategy&apos;s rules, and proposes - or executes - trades strictly inside your risk limits. Every analysis, proposal
            and execution is audited.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href="/register" className="btn-primary px-6 py-3 text-base">Create your account</Link>
            <Link href="/login" className="btn-ghost px-6 py-3 text-base">Sign in to terminal</Link>
          </div>
          <p className="mt-6 text-xs text-slate-500">
            Trading involves substantial risk of loss. Euaggelion AI provides analysis and execution tooling - never
            guaranteed profits or win rates.
          </p>
        </div>

        <div className="card relative overflow-hidden p-6">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
            <div className="text-sm font-medium text-slate-300">Live terminal preview</div>
            <div className="badge bg-profit/10 text-profit ring-1 ring-profit/30">Illustrative UI</div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-4">
            {[
              { label: "Equity", value: "—", note: "Connect MT5 for live values" },
              { label: "Daily P/L", value: "—", note: "From verified trades only" },
              { label: "Active strategy", value: "Custom AI", note: "Confluence ≥ 70" },
              { label: "Operating mode", value: "Semi-auto", note: "You approve each trade" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-white/[0.05] bg-ink-850/60 p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">{s.label}</div>
                <div className="mt-1 font-display text-xl font-semibold text-white">{s.value}</div>
                <div className="mt-1 text-xs text-slate-500">{s.note}</div>
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-xl border border-white/[0.05] bg-ink-850/60 p-4 font-mono text-xs leading-relaxed">
            <div className="text-gold-300">Euaggelion AI</div>
            <div className="mt-1 text-slate-400">
              Analysed Volatility 75 on M15 with Custom AI Strategy. Confluence score 74/100 - EMA structure bullish (+30),
              MACD momentum bullish (+25), RSI above midline (+10), near swing support (+10). BUY setup qualifies. Proposal
              prepared: lot 0.02, SL/TP set from ATR. Awaiting your approval.
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="py-16">
        <h2 className="font-display text-3xl font-bold text-white">A serious AI trading terminal</h2>
        <p className="mt-3 max-w-2xl text-slate-400">Not a chatbot bolted onto a chart. Six integrated systems with separation between AI intelligence, strategy logic, risk validation and execution.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="card p-6 transition hover:border-gold-500/30">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-gold-500/10 text-gold-400 ring-1 ring-gold-500/20">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={f.icon} /></svg>
              </div>
              <h3 className="mt-4 font-semibold text-white">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="modes" className="py-16">
        <h2 className="font-display text-3xl font-bold text-white">You decide how much control the AI has</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            { name: "Analysis", body: "The AI analyses markets and explains setups. It cannot execute anything.", accent: "text-azure-300" },
            { name: "Semi-Automatic", body: "The AI proposes fully-priced trades; nothing reaches the broker without your explicit approval.", accent: "text-gold-300" },
            { name: "Fully Automatic", body: "The AI executes within your hard risk limits - enabled only after an explicit, audited confirmation on your account.", accent: "text-profit" },
          ].map((m) => (
            <div key={m.name} className="card p-6">
              <div className={`font-display text-lg font-semibold ${m.accent}`}>{m.name}</div>
              <p className="mt-2 text-sm text-slate-400">{m.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="journey" className="py-16">
        <h2 className="font-display text-3xl font-bold text-white">From sign-up to supervised trading</h2>
        <ol className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            "Register and secure your account",
            "Connect your Deriv MT5 account - verified live, never simulated",
            "Select a strategy and configure its parameters",
            "Set risk limits and choose your operating mode",
            "Talk to Euaggelion AI in natural language",
            "AI analyses the market through your strategy",
            "Approve proposals or let automation work within limits",
            "Monitor every position, decision and audit entry",
          ].map((step, i) => (
            <li key={i} className="card p-5">
              <div className="font-mono text-xs text-gold-400">STEP {String(i + 1).padStart(2, "0")}</div>
              <div className="mt-2 text-sm text-slate-300">{step}</div>
            </li>
          ))}
        </ol>
      </section>

      <footer className="flex flex-col items-center justify-between gap-4 border-t border-white/[0.06] py-10 text-sm text-slate-500 md:flex-row">
        <Logo size="sm" />
        <div className="max-w-xl text-center md:text-right">
          Trading derivatives involves substantial risk of loss and is not suitable for all investors. Euaggelion AI is a
          technology platform, not an investment adviser, and makes no performance guarantees.
        </div>
      </footer>
    </main>
  );
}
