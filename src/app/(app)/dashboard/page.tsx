"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StatCard, Badge } from "@/components/StatCard";
import { PriceChart } from "@/components/PriceChart";
import { api, post } from "@/lib/client";
import { money, pct, when, pnlClass } from "@/lib/format";

const TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"];
const SYMBOLS = ["R_75", "R_100", "R_50", "R_25", "R_10", "1HZ75V", "1HZ100V", "BOOM500", "CRASH500", "stpRNG"];
const SYMBOL_LABELS: Record<string, string> = {
  R_75: "Volatility 75", R_100: "Volatility 100", R_50: "Volatility 50", R_25: "Volatility 25",
  R_10: "Volatility 10", "1HZ75V": "Volatility 75 (1s)", "1HZ100V": "Volatility 100 (1s)",
  BOOM500: "Boom 500", CRASH500: "Crash 500", stpRNG: "Step Index",
};

export default function DashboardPage() {
  const [symbol, setSymbol] = useState("R_75");
  const [timeframe, setTimeframe] = useState("M15");
  const [market, setMarket] = useState<any>(null);
  const [trades, setTrades] = useState<any>(null);
  const [accounts, setAccounts] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const loadMarket = useCallback(async () => {
    try {
      const data = await api(`/api/market?symbol=${symbol}&timeframe=${timeframe}`);
      setMarket(data);
      if (data.error) setError(data.error);
      else setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Market data unavailable");
    }
  }, [symbol, timeframe]);

  const loadTrades = useCallback(async () => {
    const data = await api("/api/trades").catch(() => null);
    if (data) setTrades(data);
  }, []);

  const loadAccounts = useCallback(async () => {
    const data = await api("/api/accounts").catch(() => null);
    if (data) setAccounts(data);
  }, []);

  useEffect(() => {
    loadMarket();
    loadTrades();
    loadAccounts();
    const t = setInterval(loadMarket, 30000);
    return () => clearInterval(t);
  }, [loadMarket, loadTrades, loadAccounts]);

  async function sync() {
    setSyncing(true);
    await post("/api/accounts/sync").catch(() => {});
    await loadAccounts();
    setSyncing(false);
  }

  const primary = trades?.primary;
  const stats = trades?.stats;
  const hasAccount = Boolean(primary);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Trading Dashboard</h1>
          <p className="text-sm text-slate-400">Account, trading and market overview from your connected Deriv MT5 account.</p>
        </div>
        <button className="btn-ghost" onClick={sync} disabled={syncing}>{syncing ? "Syncing…" : "Sync accounts"}</button>
      </div>

      {!hasAccount && (
        <div className="card border-gold-500/30 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-gold-300">No MT5 account connected</div>
              <p className="mt-1 text-sm text-slate-400">Connect your Deriv MT5 account to populate balances, equity, positions and history. Figures below remain empty until a live connection is verified.</p>
            </div>
            <Link href="/accounts" className="btn-primary">Connect Deriv MT5</Link>
          </div>
        </div>
      )}

      {error && (
        <div className="card border-loss/30 p-4 text-sm text-loss">
          Market data notice: {error} The platform does not substitute simulated prices for unavailable live data.
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Balance" value={hasAccount ? money(primary.balance, primary.currency) : "—"} note={primary ? `Account ${primary.login} · ${primary.kind}` : "Connect an account"} />
        <StatCard label="Equity" value={hasAccount ? money(primary.equity, primary.currency) : "—"} note={primary ? `Last sync ${when(primary.lastSyncAt)}` : undefined} />
        <StatCard label="Used / Free Margin" value={hasAccount ? `${money(primary.margin, primary.currency)} / ${money(primary.freeMargin, primary.currency)}` : "—"} />
        <StatCard label="Floating P/L" value={hasAccount ? money(primary.floatingPnl, primary.currency) : "—"} tone={primary?.floatingPnl > 0 ? "profit" : primary?.floatingPnl < 0 ? "loss" : "default"} />
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Daily P/L" value={stats ? money(stats.dailyPnl) : "—"} tone={stats?.dailyPnl > 0 ? "profit" : stats?.dailyPnl < 0 ? "loss" : "default"} note="Realized, from verified trades" />
        <StatCard label="Weekly P/L" value={stats ? money(stats.weeklyPnl) : "—"} tone={stats?.weeklyPnl > 0 ? "profit" : stats?.weeklyPnl < 0 ? "loss" : "default"} />
        <StatCard label="Monthly P/L" value={stats ? money(stats.monthlyPnl) : "—"} tone={stats?.monthlyPnl > 0 ? "profit" : stats?.monthlyPnl < 0 ? "loss" : "default"} />
        <StatCard label="Total Volume" value={stats ? `${stats.openTrades + stats.closedTrades} trades` : "—"} note={`${stats?.openTrades ?? 0} open · ${stats?.closedTrades ?? 0} closed`} />
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Win rate" value={stats ? pct(stats.winRate) : "—"} note={`${stats?.wins ?? 0}W / ${stats?.losses ?? 0}L`} />
        <StatCard label="Net P/L (closed)" value={stats ? money(stats.netPnl) : "—"} tone={stats?.netPnl > 0 ? "profit" : stats?.netPnl < 0 ? "loss" : "default"} />
        <StatCard label="Pending proposals" value={trades?.pendingProposals?.length ?? 0} note={trades?.pendingProposals?.length ? <Link href="/monitor" className="text-gold-300 hover:underline">Review in monitor</Link> : "No approvals waiting"} tone="gold" />
        <StatCard label="Accounts" value={accounts?.accounts?.length ?? 0} note="Connected Deriv MT5 accounts" />
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">{market?.label ?? SYMBOL_LABELS[symbol]}</h2>
            <div className="mt-1 flex items-center gap-3 text-sm">
              <span className="font-mono text-white">{market?.spot ?? "—"}</span>
              <Badge kind={market?.source === "deriv_api" ? "ok" : "bad"}>
                {market?.source === "deriv_api" ? "Live · Deriv API" : "Data unavailable"}
              </Badge>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto py-2" value={symbol} onChange={(e) => setSymbol(e.target.value)} aria-label="Instrument">
              {SYMBOLS.map((s) => <option key={s} value={s}>{SYMBOL_LABELS[s]}</option>)}
            </select>
            <div className="flex rounded-xl border border-white/10 bg-ink-850 p-1">
              {TIMEFRAMES.map((tf) => (
                <button key={tf} onClick={() => setTimeframe(tf)} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${timeframe === tf ? "bg-gold-500 text-ink-950" : "text-slate-400 hover:text-white"}`}>{tf}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-4">
          {market?.candles?.length ? <PriceChart candles={market.candles} /> : <div className="grid h-[380px] place-items-center text-sm text-slate-500">{market?.error ?? "Loading market data…"}</div>}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] p-5">
          <h2 className="font-display text-lg font-semibold text-white">Trading history</h2>
          <Link href="/monitor" className="text-sm text-gold-300 hover:underline">Open trade monitor</Link>
        </div>
        {/* Mobile: stacked trade cards */}
        <div className="divide-y divide-white/[0.04] md:hidden">
          {(trades?.history ?? []).length === 0 && (
            <div className="p-6 text-center text-sm text-slate-500">No closed trades yet. History records only verified executions.</div>
          )}
          {(trades?.history ?? []).slice(0, 10).map((t: any) => (
            <div key={t.id} className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-white">{t.instrument}</span>
                  <span className={`text-xs font-semibold ${t.direction === "BUY" ? "text-profit" : "text-loss"}`}>{t.direction}</span>
                  <Badge kind={t.source === "AI" ? "gold" : "info"}>{t.source}</Badge>
                </div>
                <span className={`font-mono text-sm ${pnlClass(t.closedPnl ?? 0)}`}>{money(t.closedPnl)}</span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-400">
                <div><span className="text-slate-500">Lots</span> <span className="font-mono">{t.lotSize}</span></div>
                <div><span className="text-slate-500">Entry</span> <span className="font-mono">{t.entryPrice || "—"}</span></div>
                <div><span className="text-slate-500">Exit</span> <span className="font-mono">{t.currentPrice || "—"}</span></div>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Closed {when(t.closedAt)}</div>
            </div>
          ))}
        </div>

        {/* Tablet/desktop: full table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="table-base">
            <thead>
              <tr><th>Instrument</th><th>Direction</th><th>Lots</th><th>Entry</th><th>Exit</th><th>P/L</th><th>Source</th><th>Closed</th></tr>
            </thead>
            <tbody>
              {(trades?.history ?? []).length === 0 && (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">No closed trades yet. History records only verified executions.</td></tr>
              )}
              {(trades?.history ?? []).slice(0, 10).map((t: any) => (
                <tr key={t.id} className="hover:bg-white/[0.02]">
                  <td className="font-medium text-white">{t.instrument}</td>
                  <td><span className={t.direction === "BUY" ? "text-profit" : "text-loss"}>{t.direction}</span></td>
                  <td className="font-mono">{t.lotSize}</td>
                  <td className="font-mono">{t.entryPrice || "—"}</td>
                  <td className="font-mono">{t.currentPrice || "—"}</td>
                  <td className={`font-mono ${pnlClass(t.closedPnl ?? 0)}`}>{money(t.closedPnl)}</td>
                  <td><Badge kind={t.source === "AI" ? "gold" : "info"}>{t.source}</Badge></td>
                  <td className="text-slate-400">{when(t.closedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
