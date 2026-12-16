"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { money } from "@/lib/format";

export default function BacktestPage() {
  const [strategies, setStrategies] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [form, setForm] = useState({ strategyId: "trend-following", instrument: "R_75", timeframe: "M15", dateFrom: "", dateTo: "", riskPercent: 1 });
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api("/api/strategies").then((d) => setStrategies(d.strategies ?? [])).catch(() => {});
    api("/api/backtest").then((d) => { setRuns(d.runs ?? []); setEnabled(d.backtestingEnabled); }).catch(() => {});
    const now = new Date();
    const from = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    setForm((f) => ({ ...f, dateFrom: from.toISOString().slice(0, 10), dateTo: now.toISOString().slice(0, 10) }));
  }, []);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await post("/api/backtest", { ...form, riskPercent: Number(form.riskPercent) });
      setResult(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Backtest failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Strategy Backtesting Centre</h1>
        <p className="mt-1 text-sm text-slate-400">
          Historical simulations over real candle data from the market data source. Results are clearly separated from live
          performance and never predict the future.
        </p>
      </div>

      {!enabled && (
        <div className="card border-gold-500/30 p-5 text-sm text-gold-300">The Backtesting Centre requires a Basic plan or higher. Upgrade in Settings &amp; Plan.</div>
      )}

      <section className="card p-6">
        <form onSubmit={run} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="label">Strategy</label>
            <select className="input" value={form.strategyId} onChange={(e) => setForm({ ...form, strategyId: e.target.value })}>
              {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Instrument</label>
            <select className="input" value={form.instrument} onChange={(e) => setForm({ ...form, instrument: e.target.value })}>
              {["R_75", "R_100", "R_50", "R_25", "R_10", "1HZ75V", "1HZ100V", "BOOM500", "CRASH500", "stpRNG"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Timeframe</label>
            <select className="input" value={form.timeframe} onChange={(e) => setForm({ ...form, timeframe: e.target.value })}>
              {["M1", "M5", "M15", "M30", "H1", "H4", "D1"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="label">From</label>
            <input type="date" className="input" value={form.dateFrom} onChange={(e) => setForm({ ...form, dateFrom: e.target.value })} required />
          </div>
          <div>
            <label className="label">To</label>
            <input type="date" className="input" value={form.dateTo} onChange={(e) => setForm({ ...form, dateTo: e.target.value })} required />
          </div>
          <div>
            <label className="label">Risk %/trade</label>
            <input type="number" className="input" min={0.1} max={10} step={0.1} value={form.riskPercent} onChange={(e) => setForm({ ...form, riskPercent: Number(e.target.value) })} />
          </div>
          <div className="flex items-end lg:col-span-2">
            <button type="submit" className="btn-primary w-full" disabled={busy || !enabled}>{busy ? "Running simulation…" : "Run backtest"}</button>
          </div>
        </form>
        {error && <div className="mt-4 rounded-xl bg-loss/10 px-4 py-3 text-sm text-loss ring-1 ring-loss/30">{error}</div>}
      </section>

      {result && (
        <section className="space-y-5 animate-fade-up">
          <div className="card border-azure-500/30 p-4 text-xs text-azure-200">{result.disclaimer}</div>
          <div className="card p-4 text-xs text-slate-400">
            Data source: <span className="font-mono text-profit">{result.source === "deriv_api" ? "LIVE Deriv market data" : result.source}</span> · {result.candlesTested} candles tested · {result.instrument} on {result.timeframe}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { l: "Total trades", v: result.totalTrades },
              { l: "Win rate", v: `${result.winRate.toFixed(1)}%` },
              { l: "Net P/L", v: money(result.netPnl) },
              { l: "Max drawdown", v: `${result.maxDrawdown.toFixed(1)}%` },
              { l: "Profit factor", v: Number.isFinite(result.profitFactor) ? result.profitFactor : "∞" },
              { l: "Avg risk:reward", v: result.avgRiskReward ? `1 : ${result.avgRiskReward}` : "—" },
              { l: "Winning trades", v: result.winningTrades },
              { l: "Losing trades", v: result.losingTrades },
            ].map((s) => (
              <div key={s.l} className="card p-5">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">{s.l}</div>
                <div className={`mt-1 font-display text-xl font-semibold ${s.l === "Net P/L" ? (result.netPnl > 0 ? "text-profit" : "text-loss") : "text-white"}`}>{s.v}</div>
              </div>
            ))}
          </div>

          <div className="card overflow-x-auto">
            <div className="border-b border-white/[0.06] p-5 text-sm font-semibold text-white">Simulated trade log (latest 100)</div>
            <table className="table-base">
              <thead><tr><th>#</th><th>Direction</th><th>Entry time</th><th>Entry</th><th>Exit</th><th>SL</th><th>TP</th><th>P/L</th><th>Outcome</th></tr></thead>
              <tbody>
                {result.trades.map((t: any, i: number) => (
                  <tr key={i}>
                    <td className="text-slate-500">{i + 1}</td>
                    <td><span className={t.direction === "BUY" ? "text-profit" : "text-loss"}>{t.direction}</span></td>
                    <td className="text-slate-400">{new Date(t.entryTime * 1000).toLocaleString()}</td>
                    <td className="font-mono">{t.entryPrice.toFixed(2)}</td>
                    <td className="font-mono">{t.exitPrice.toFixed(2)}</td>
                    <td className="font-mono">{t.stopLoss.toFixed(2)}</td>
                    <td className="font-mono">{t.takeProfit.toFixed(2)}</td>
                    <td className={`font-mono ${t.pnl > 0 ? "text-profit" : "text-loss"}`}>{money(t.pnl)}</td>
                    <td><Badge kind={t.outcome === "WIN" ? "ok" : "bad"}>{t.outcome}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Previous runs</h2>
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Strategy</th><th>Instrument</th><th>Timeframe</th><th>Trades</th><th>Win rate</th><th>Net P/L</th><th>Run at</th></tr></thead>
            <tbody>
              {runs.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">No backtests run yet.</td></tr>}
              {runs.map((r: any) => (
                <tr key={r.id}>
                  <td className="text-white">{r.strategyId}</td>
                  <td>{r.instrument}</td>
                  <td>{r.timeframe}</td>
                  <td>{r.result?.totalTrades ?? "—"}</td>
                  <td>{r.result?.winRate != null ? `${r.result.winRate.toFixed(1)}%` : "—"}</td>
                  <td className={r.result?.netPnl > 0 ? "text-profit" : "text-loss"}>{r.result?.netPnl != null ? money(r.result.netPnl) : "—"}</td>
                  <td className="text-slate-400">{new Date(r.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
