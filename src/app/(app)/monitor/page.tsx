"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { money, when, pnlClass } from "@/lib/format";

export default function MonitorPage() {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [trades, proposals, notifications] = await Promise.all([
      api("/api/trades").catch(() => null),
      api("/api/proposals").catch(() => null),
      api("/api/notifications").catch(() => null),
    ]);
    if (trades) setData({ trades, proposals, notifications });
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  async function act(proposalId: string, action: "approve" | "reject") {
    setBusy(true);
    setMessage(null);
    try {
      const res = await post("/api/proposals", { proposalId, action });
      setMessage(res.message ?? (action === "approve" ? (res.executed ? "Trade executed and verified with the broker response." : "Execution did not complete: " + res.message) : "Proposal rejected."));
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function closeAll() {
    setBusy(true);
    try {
      const res = await post("/api/trades", {});
      setMessage(`Processed ${res.results?.length ?? 0} open position(s).`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const pending = data?.trades?.pendingProposals ?? [];
  const open = data?.trades?.openTrades ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Live Trade Monitor</h1>
          <p className="mt-1 text-sm text-slate-400">
            Status comes from verified broker execution - never assumed. Execution bridge: {data?.trades?.executionBridge?.label}.
          </p>
        </div>
        {open.length > 0 && <button className="btn-danger" onClick={closeAll} disabled={busy}>Close AI positions</button>}
      </div>

      {message && <div className="card border-gold-500/30 p-4 text-sm text-slate-200">{message}</div>}

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Proposals awaiting approval ({pending.length})</h2>
        {pending.length === 0 ? (
          <div className="card p-6 text-sm text-slate-500">No pending proposals. The AI creates proposals when strategy conditions are met and risk checks pass.</div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {pending.map((p: any) => (
              <div key={p.id} className="card border-gold-500/30 p-5">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-white">
                    <span className={p.direction === "BUY" ? "text-profit" : "text-loss"}>{p.direction}</span> {p.instrument}
                  </div>
                  <Badge kind="gold">Pending</Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-400">
                  <div>Lot: <span className="font-mono text-slate-200">{p.lotSize}</span></div>
                  <div>Confidence: <span className="font-mono text-slate-200">{p.confidence != null ? `${Math.round(p.confidence)}%` : "—"}</span></div>
                  <div>Stop-loss: <span className="font-mono text-slate-200">{p.stopLoss ?? "—"}</span></div>
                  <div>Take-profit: <span className="font-mono text-slate-200">{p.takeProfit ?? "—"}</span></div>
                </div>
                <p className="mt-3 rounded-xl bg-ink-850/70 p-3 text-xs leading-relaxed text-slate-400">{p.rationale}</p>
                <div className="mt-4 flex gap-2">
                  <button className="btn-primary flex-1" onClick={() => act(p.id, "approve")} disabled={busy}>Approve &amp; execute</button>
                  <button className="btn-ghost flex-1" onClick={() => act(p.id, "reject")} disabled={busy}>Reject</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Open positions ({open.length})</h2>
        {/* Mobile: stacked position cards */}
        <div className="card divide-y divide-white/[0.04] md:hidden">
          {open.length === 0 && <div className="p-6 text-center text-sm text-slate-500">No open positions.</div>}
          {open.map((t: any) => (
            <div key={t.id} className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-white">{t.instrument}</span>
                  <span className={`text-xs font-semibold ${t.direction === "BUY" ? "text-profit" : "text-loss"}`}>{t.direction}</span>
                  <Badge kind="ok">{t.status}</Badge>
                </div>
                <span className={`font-mono text-sm ${pnlClass(t.floatingPnl)}`}>{money(t.floatingPnl)}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-400">
                <div><span className="text-slate-500">Lots</span> <span className="font-mono">{t.lotSize}</span></div>
                <div><span className="text-slate-500">Entry</span> <span className="font-mono">{t.entryPrice || "—"}</span></div>
                <div><span className="text-slate-500">Current</span> <span className="font-mono">{t.currentPrice || "—"}</span></div>
                <div><span className="text-slate-500">SL / TP</span> <span className="font-mono">{t.stopLoss ?? "—"} / {t.takeProfit ?? "—"}</span></div>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">{t.strategyId ?? "Manual"} · Opened {when(t.openedAt)}</div>
            </div>
          ))}
        </div>

        {/* Tablet/desktop: full table */}
        <div className="card hidden overflow-x-auto md:block">
          <table className="table-base">
            <thead>
              <tr><th>Instrument</th><th>Direction</th><th>Lots</th><th>Entry</th><th>Current</th><th>SL</th><th>TP</th><th>Floating P/L</th><th>Strategy</th><th>Status</th><th>Opened</th></tr>
            </thead>
            <tbody>
              {open.length === 0 && <tr><td colSpan={11} className="px-4 py-10 text-center text-sm text-slate-500">No open positions.</td></tr>}
              {open.map((t: any) => (
                <tr key={t.id} className="hover:bg-white/[0.02]">
                  <td className="font-medium text-white">{t.instrument}</td>
                  <td><span className={t.direction === "BUY" ? "text-profit" : "text-loss"}>{t.direction}</span></td>
                  <td className="font-mono">{t.lotSize}</td>
                  <td className="font-mono">{t.entryPrice || "—"}</td>
                  <td className="font-mono">{t.currentPrice || "—"}</td>
                  <td className="font-mono">{t.stopLoss ?? "—"}</td>
                  <td className="font-mono">{t.takeProfit ?? "—"}</td>
                  <td className={`font-mono ${pnlClass(t.floatingPnl)}`}>{money(t.floatingPnl)}</td>
                  <td className="text-slate-400">{t.strategyId ?? "—"}</td>
                  <td><Badge kind="ok">{t.status}</Badge></td>
                  <td className="text-slate-400">{when(t.openedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Notifications</h2>
        <div className="card divide-y divide-white/[0.04]">
          {(data?.notifications?.notifications ?? []).length === 0 && <div className="p-6 text-sm text-slate-500">No notifications yet.</div>}
          {(data?.notifications?.notifications ?? []).slice(0, 12).map((n: any) => (
            <div key={n.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <div className="text-sm font-medium text-white">{n.title}</div>
                <div className="mt-0.5 text-xs text-slate-400">{n.body}</div>
              </div>
              <div className="shrink-0 text-[11px] text-slate-500">{when(n.createdAt)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
