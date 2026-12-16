"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";

const SYMBOLS = ["R_75", "R_100", "R_50", "R_25", "R_10", "1HZ75V", "1HZ100V", "BOOM500", "CRASH500", "stpRNG"];

export default function StrategiesPage() {
  const [data, setData] = useState<any>(null);
  const [detail, setDetail] = useState<any>(null);
  const [activating, setActivating] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const d = await api("/api/strategies").catch((e) => ({ error: String(e) }));
    setData(d);
  }

  useEffect(() => { load(); }, []);

  const activations: any[] = data?.activations ?? [];
  const activationFor = (id: string) => activations.find((a) => a.strategyId === id);

  async function activate() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await post("/api/strategies/activate", {
        strategyId: activating.id,
        mode: activating.mode,
        instruments: activating.instruments,
        timeframe: activating.timeframe,
        config: activating.config,
        setActive: true,
      });
      setMessage(`${activating.name} is now your active strategy. Euaggelion AI has loaded its rules.`);
      setActivating(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Activation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">AI Strategy Marketplace</h1>
        <p className="mt-1 text-sm text-slate-400">
          Ten fully-specified strategies with real, implemented trading rules. Activating a strategy loads its complete
          rulebook into Euaggelion AI&apos;s context.
        </p>
        {data?.plan && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-400">
            <Badge kind="info">{data.plan.name} plan</Badge>
            <span>{activations.length}/{data.plan.maxActivations} strategy slots used</span>
          </div>
        )}
      </div>

      {message && <div className="card border-profit/30 p-4 text-sm text-profit">{message}</div>}
      {error && !activating && <div className="card border-loss/30 p-4 text-sm text-loss">{error}</div>}

      {activations.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Your activations</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {activations.map((a: any) => {
              const s = (data.strategies ?? []).find((x: any) => x.id === a.strategyId);
              return (
                <div key={a.id} className={`card p-4 ${a.active ? "border-gold-500/40" : ""}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-white">{s?.name ?? a.strategyId}</div>
                      <div className="mt-1 text-xs text-slate-500">{a.instruments.join(", ")} · {a.timeframe}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      {a.active && <Badge kind="gold">Active</Badge>}
                      <Badge kind={a.mode === "ANALYSIS_ONLY" ? "info" : a.mode === "DEMO" ? "warn" : "ok"}>{a.mode.replace("_", " ")}</Badge>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {(data?.strategies ?? []).map((s: any) => {
          const activation = activationFor(s.id);
          return (
            <div key={s.id} className={`card flex flex-col p-6 ${activation?.active ? "border-gold-500/40" : ""} ${s.enabled === false ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-white">{s.name}</h3>
                <Badge kind={s.riskLevel === "HIGH" ? "bad" : s.riskLevel === "LOW" ? "ok" : "warn"}>{s.riskLevel}</Badge>
              </div>
              <p className="mt-2 text-sm text-slate-400">{s.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {s.timeframes.slice(0, 4).map((tf: string) => <span key={tf} className="rounded-md bg-white/[0.04] px-2 py-0.5 text-[11px] text-slate-400">{tf}</span>)}
                {s.indicators.slice(0, 3).map((i: string) => <span key={i} className="rounded-md bg-azure-500/10 px-2 py-0.5 text-[11px] text-azure-300">{i}</span>)}
              </div>
              <div className="mt-5 flex flex-1 items-end gap-2">
                <button className="btn-ghost flex-1" onClick={() => setDetail(s)}>View details</button>
                <button className="btn-primary flex-1" onClick={() => setActivating({ ...s, mode: "ANALYSIS_ONLY", instruments: [s.instruments[0]], timeframe: s.timeframes[0], config: {} })} disabled={s.enabled === false}>
                  {activation ? "Configure" : "Activate"}
                </button>
              </div>
            </div>
          );
        })}
      </section>

      {detail && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4" onClick={() => setDetail(null)}>
          <div className="card my-8 w-full max-w-2xl p-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-xl font-bold text-white">{detail.name}</h3>
                <p className="mt-1 text-sm text-slate-400">{detail.tagline}</p>
              </div>
              <button onClick={() => setDetail(null)} className="text-slate-500 hover:text-white">✕</button>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">{detail.description}</p>
            <Mql5Section code={detail.mql5Code} strategyId={detail.id} />
            <div className="mt-6 space-y-4 text-sm">
              <Section title="Methodology" items={[detail.methodology]} />
              <Section title="Suitable market conditions" items={detail.marketConditions} />
              <Section title="Supported instruments" items={[detail.instruments.join(", ")]} />
              <Section title="Supported timeframes" items={[detail.timeframes.join(", ")]} />
              <Section title="Technical indicators" items={detail.indicators} />
              <Section title="Entry conditions" items={detail.entryConditions} />
              <Section title="Exit conditions" items={detail.exitConditions} />
              <Section title="Stop-loss rules" items={detail.stopLossRules} />
              <Section title="Take-profit rules" items={detail.takeProfitRules} />
            </div>
            <div className="mt-6 rounded-xl bg-loss/10 p-4 text-xs text-slate-400 ring-1 ring-loss/20">
              Risk level: {detail.riskLevel}. All strategies involve risk. Historical or backtested results are not
              indicators of future performance and no win rate is guaranteed.
            </div>
          </div>
        </div>
      )}

      {activating && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4" onClick={() => setActivating(null)}>
          <div className="card my-8 w-full max-w-xl p-8" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-xl font-bold text-white">Activate {activating.name}</h3>
            <div className="mt-6 space-y-4">
              <div>
                <label className="label">Operating mode</label>
                <div className="grid gap-2">
                  {[
                    { v: "ANALYSIS_ONLY", t: "Analysis only", d: "AI analyses and advises; never executes trades." },
                    { v: "DEMO", t: "Demo", d: "Propose trades for demo-account style review with approvals." },
                    { v: "LIVE", t: "Live", d: "Trades may be routed to your connected account (within mode + risk limits)." },
                  ].map((m) => (
                    <label key={m.v} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${activating.mode === m.v ? "border-gold-500/50 bg-gold-500/5" : "border-white/10 hover:border-white/20"}`}>
                      <input type="radio" name="mode" className="mt-1" checked={activating.mode === m.v} onChange={() => setActivating({ ...activating, mode: m.v })} />
                      <span><span className="block text-sm font-medium text-white">{m.t}</span><span className="block text-xs text-slate-400">{m.d}</span></span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="label">Instruments</label>
                <div className="flex flex-wrap gap-2">
                  {SYMBOLS.map((sym) => (
                    <button key={sym} onClick={() => {
                      const has = activating.instruments.includes(sym);
                      setActivating({ ...activating, instruments: has ? activating.instruments.filter((x: string) => x !== sym) : [...activating.instruments, sym] });
                    }} className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${activating.instruments.includes(sym) ? "bg-gold-500 text-ink-950" : "bg-white/[0.05] text-slate-400 hover:text-white"}`}>{sym}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label">Timeframe</label>
                <select className="input" value={activating.timeframe} onChange={(e) => setActivating({ ...activating, timeframe: e.target.value })}>
                  {activating.timeframes.map((tf: string) => <option key={tf}>{tf}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Parameters (strategy defaults pre-applied)</label>
                <textarea
                  className="input font-mono text-xs"
                  rows={4}
                  defaultValue={JSON.stringify({ ...activating.defaultConfig, ...activating.config }, null, 2)}
                  onChange={(e) => {
                    try { activating.config = JSON.parse(e.target.value || "{}"); } catch { /* keep last valid */ }
                  }}
                />
              </div>
              {error && <div className="rounded-xl bg-loss/10 px-4 py-3 text-sm text-loss ring-1 ring-loss/30">{error}</div>}
              <div className="flex gap-3">
                <button className="btn-primary flex-1" onClick={activate} disabled={busy || activating.instruments.length === 0}>{busy ? "Activating…" : "Activate strategy"}</button>
                <button className="btn-ghost" onClick={() => setActivating(null)}>Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Mql5Section({ code, strategyId }: { code: string | null; strategyId: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  }
  return (
    <div className="mt-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">MQL5 source (Expert Advisor)</div>
          <div className="mt-0.5 text-xs text-slate-500">The exact rules above, written as a standalone MT5 EA - the AI can walk you through it line by line.</div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setOpen((o) => !o)}>{open ? "Hide code" : "View code"}</button>
          <button className="btn-ghost px-3 py-1.5 text-xs" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
      </div>
      {open && (
        <pre className="mt-3 max-h-96 overflow-auto rounded-xl bg-ink-950 p-4 text-[11px] leading-relaxed text-slate-300 ring-1 ring-white/[0.06]" data-strategy={strategyId}><code>{code}</code></pre>
      )}
    </div>
  );
}

function Section({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">{title}</div>
      <ul className="mt-1.5 space-y-1 text-slate-300">
        {items.map((item, i) => <li key={i} className="flex gap-2"><span className="text-slate-600">•</span><span>{item}</span></li>)}
      </ul>
    </div>
  );
}
