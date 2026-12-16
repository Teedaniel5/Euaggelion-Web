"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { money, when, pnlClass } from "@/lib/format";

export default function MonitorPage() {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  // --- Manual trade form state ---
  const [mt, setMt] = useState({ instrument: "R_75", direction: "BUY", lotSize: "0.01", stopLoss: "", takeProfit: "" });
  const [mtSpec, setMtSpec] = useState<any>(null);
  const [mtBusy, setMtBusy] = useState(false);
  const [mtMsg, setMtMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api("/api/monitor").catch(() => null);
    if (d) setData(d);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      // Pause background polling when the tab is hidden to respect broker API quotas.
      if (!paused && document.visibilityState === "visible") load();
    }, 5000);
    return () => clearInterval(t);
  }, [load, paused]);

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

  async function closeOne(tradeId: string) {
    setBusy(true);
    try {
      const res = await post("/api/trades", { tradeIds: [tradeId] });
      setMessage(res.results?.[0]?.message ?? "Close requested.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function fetchSpec() {
    setMtBusy(true);
    setMtMsg(null);
    setMtSpec(null);
    try {
      const res = await api(`/api/trades/manual?instrument=${encodeURIComponent(mt.instrument.trim())}`);
      if (res.spec) {
        setMtSpec(res.spec);
        if (res.spec.bid != null && res.spec.ask != null) {
          const price = mt.direction === "BUY" ? res.spec.ask : res.spec.bid;
          setMt((f) => ({
            ...f,
            stopLoss: f.stopLoss || String(mt.direction === "BUY" ? +(price - (price * 0.005)).toFixed(5) : +(price + (price * 0.005)).toFixed(5)),
            takeProfit: f.takeProfit || String(mt.direction === "BUY" ? +(price + (price * 0.01)).toFixed(5) : +(price - (price * 0.01)).toFixed(5)),
          }));
        }
      } else {
        setMtMsg(res.error ?? "Could not fetch instrument specification.");
      }
    } catch (err) {
      setMtMsg(err instanceof Error ? err.message : "Could not fetch instrument specification.");
    } finally {
      setMtBusy(false);
    }
  }

  async function submitManualTrade(e: React.FormEvent) {
    e.preventDefault();
    setMtBusy(true);
    setMtMsg(null);
    try {
      const res = await post("/api/trades/manual", {
        instrument: mt.instrument.trim().toUpperCase(),
        direction: mt.direction,
        lotSize: Number(mt.lotSize),
        stopLoss: mt.stopLoss ? Number(mt.stopLoss) : null,
        takeProfit: mt.takeProfit ? Number(mt.takeProfit) : null,
      });
      setMtMsg(res.message ?? (res.executed ? "Order executed." : "Order was not executed."));
      if (res.executed) {
        setMt((f) => ({ ...f, stopLoss: "", takeProfit: "" }));
        setMtSpec(null);
      }
      await load();
    } catch (err) {
      setMtMsg(err instanceof Error ? err.message : "Order failed");
    } finally {
      setMtBusy(false);
    }
  }

  const pending = data?.pendingProposals ?? [];
  const open = data?.openTrades ?? [];
  const broker = data?.brokerAccount ?? null;
  const liveCount = open.filter((t: any) => t.liveSource === "metaapi").length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-white">Live Trade Monitor</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-profit/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-profit ring-1 ring-profit/30">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-profit opacity-75"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-profit"></span>
              </span>
              {paused ? "Paused" : "Live"}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {data
              ? `Broker-linked status · refreshed ${when(data.timestamp)}${paused ? " · polling paused" : ""}`
              : "Connecting to the broker bridge…"}
            {open.length > 0 && ` · ${liveCount}/${open.length} position(s) priced live from MetaApi`}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => setPaused((p) => !p)}>{paused ? "Resume live feed" : "Pause live feed"}</button>
          {open.length > 0 && <button className="btn-danger" onClick={closeAll} disabled={busy}>Close AI positions</button>}
        </div>
      </div>

      {message && <div className="card border-gold-500/30 p-4 text-sm text-slate-200">{message}</div>}

      {/* --- Live broker account --- */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Live account (MetaApi)</h2>
        {!broker ? (
          <div className="card p-6 text-sm text-slate-500">No connected MT5 execution account. Connect your MT5 login on the Accounts page to see live broker numbers here.</div>
        ) : broker.liveSource === "metaapi" ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { l: "Balance", v: money(broker.balance, broker.currency) },
              { l: "Equity", v: money(broker.equity, broker.currency) },
              { l: "Margin", v: broker.margin != null ? money(broker.margin, broker.currency) : "—" },
              { l: "Free margin", v: broker.freeMargin != null ? money(broker.freeMargin, broker.currency) : "—" },
            ].map((s) => (
              <div key={s.l} className="card p-5">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">{s.l}</div>
                <div className="mt-1 font-display text-xl font-semibold text-white">{s.v}</div>
                <div className="mt-1 text-[10px] text-profit">LIVE from MetaApi</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card border-loss/30 p-5 text-sm text-slate-300">
            Broker account reached, but live numbers are unavailable right now: {broker.error ?? "bridge unreachable"}. Nothing is invented here — the platform only shows verified broker data.
          </div>
        )}
      </section>

      {/* --- Manual trade desk --- */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Manual trade desk</h2>
        <form onSubmit={submitManualTrade} className="card p-6">
          <p className="mb-4 text-xs text-slate-500">
            Place a trade yourself with full stop-loss and take-profit control. Orders are sized against the broker&apos;s real
            symbol limits and pass the same risk checks as AI trades. Nothing is simulated — this goes to your broker.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="label">Instrument</label>
              <input className="input" placeholder="e.g. R_75 or EURUSD" value={mt.instrument} onChange={(e) => setMt({ ...mt, instrument: e.target.value })} required />
            </div>
            <div>
              <label className="label">Direction</label>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setMt({ ...mt, direction: "BUY" })} className={`btn ${mt.direction === "BUY" ? "btn-primary" : "btn-ghost"}`}>BUY</button>
                <button type="button" onClick={() => setMt({ ...mt, direction: "SELL" })} className={`btn ${mt.direction === "SELL" ? "btn-danger" : "btn-ghost"}`}>SELL</button>
              </div>
            </div>
            <div>
              <label className="label">Lots</label>
              <input className="input" type="number" min="0.01" max="100" step="0.01" value={mt.lotSize} onChange={(e) => setMt({ ...mt, lotSize: e.target.value })} required />
            </div>
            <div>
              <label className="label">Stop-loss {mtSpec?.bid != null && <span className="text-slate-500">(suggested from live price)</span>}</label>
              <input className="input" type="number" step="any" value={mt.stopLoss} onChange={(e) => setMt({ ...mt, stopLoss: e.target.value })} required />
            </div>
            <div>
              <label className="label">Take-profit</label>
              <input className="input" type="number" step="any" value={mt.takeProfit} onChange={(e) => setMt({ ...mt, takeProfit: e.target.value })} required />
            </div>
            <div className="flex items-end gap-2">
              <button type="button" className="btn-ghost flex-1" onClick={fetchSpec} disabled={mtBusy}>
                {mtBusy ? "Loading…" : "Live price & limits"}
              </button>
              <button type="submit" className="btn-primary flex-1" disabled={mtBusy}>Place trade</button>
            </div>
          </div>
          {mtSpec && (
            <div className="mt-4 rounded-xl bg-ink-850/70 p-4 text-xs text-slate-400 ring-1 ring-white/[0.06]">
              <div className="font-medium text-slate-200">{mtSpec.resolvedSymbol} — live from MetaApi</div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div>Bid: <span className="font-mono text-slate-200">{mtSpec.bid ?? "—"}</span></div>
                <div>Ask: <span className="font-mono text-slate-200">{mtSpec.ask ?? "—"}</span></div>
                <div>Spread: <span className="font-mono text-slate-200">{mtSpec.spread ?? "—"}</span></div>
                <div>Min lots: <span className="font-mono text-slate-200">{mtSpec.minVolume}</span></div>
                <div>Max lots: <span className="font-mono text-slate-200">{mtSpec.maxVolume}</span></div>
                <div>Step: <span className="font-mono text-slate-200">{mtSpec.volumeStep}</span></div>
              </div>
            </div>
          )}
          {mtMsg && <div className="mt-4 rounded-xl bg-ink-850/70 px-4 py-3 text-sm text-slate-300 ring-1 ring-white/[0.06]">{mtMsg}</div>}
        </form>
      </section>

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
                  {t.liveSource === "metaapi" ? <Badge kind="ok">LIVE</Badge> : <Badge kind="gold">broker price pending</Badge>}
                </div>
                <span className={`font-mono text-sm ${pnlClass(t.liveProfit ?? t.floatingPnl)}`}>{money(t.liveProfit ?? t.floatingPnl)}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-400">
                <div><span className="text-slate-500">Lots</span> <span className="font-mono">{t.lotSize}</span></div>
                <div><span className="text-slate-500">Entry</span> <span className="font-mono">{t.entryPrice || "—"}</span></div>
                <div><span className="text-slate-500">Current</span> <span className="font-mono">{t.livePrice || t.currentPrice || "—"}</span></div>
                <div><span className="text-slate-500">SL / TP</span> <span className="font-mono">{t.stopLoss ?? "—"} / {t.takeProfit ?? "—"}</span></div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500">{t.source === "MANUAL" ? "Manual" : t.strategyId ?? "AI"} · Opened {when(t.openedAt)}</div>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => closeOne(t.id)} disabled={busy}>Close</button>
              </div>
            </div>
          ))}
        </div>

        {/* Tablet/desktop: full table */}
        <div className="card hidden overflow-x-auto md:block">
          <table className="table-base">
            <thead>
              <tr><th>Instrument</th><th>Direction</th><th>Lots</th><th>Entry</th><th>Current</th><th>SL</th><th>TP</th><th>Floating P/L</th><th>Source</th><th>Price source</th><th>Opened</th><th></th></tr>
            </thead>
            <tbody>
              {open.length === 0 && <tr><td colSpan={12} className="px-4 py-10 text-center text-sm text-slate-500">No open positions.</td></tr>}
              {open.map((t: any) => (
                <tr key={t.id} className="hover:bg-white/[0.02]">
                  <td className="font-medium text-white">{t.instrument}</td>
                  <td><span className={t.direction === "BUY" ? "text-profit" : "text-loss"}>{t.direction}</span></td>
                  <td className="font-mono">{t.lotSize}</td>
                  <td className="font-mono">{t.entryPrice || "—"}</td>
                  <td className="font-mono">{t.livePrice || t.currentPrice || "—"}</td>
                  <td className="font-mono">{t.stopLoss ?? "—"}</td>
                  <td className="font-mono">{t.takeProfit ?? "—"}</td>
                  <td className={`font-mono ${pnlClass(t.liveProfit ?? t.floatingPnl)}`}>{money(t.liveProfit ?? t.floatingPnl)}</td>
                  <td className="text-slate-400">{t.source === "MANUAL" ? "Manual" : t.strategyId ?? "AI"}</td>
                  <td>{t.liveSource === "metaapi" ? <Badge kind="ok">LIVE</Badge> : <span className="text-[11px] text-slate-500">local</span>}</td>
                  <td className="text-slate-400">{when(t.openedAt)}</td>
                  <td><button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => closeOne(t.id)} disabled={busy}>Close</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {open.length > 0 && data?.positionsSource === "unavailable" && (
          <p className="mt-2 text-[11px] text-slate-500">Live prices for these positions could not be fetched from MetaApi this cycle — displayed P/L is the last value recorded at execution. Nothing is estimated.</p>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Notifications</h2>
        <div className="card divide-y divide-white/[0.04]">
          {(data?.notifications ?? []).length === 0 && <div className="p-6 text-sm text-slate-500">No notifications yet.</div>}
          {(data?.notifications ?? []).slice(0, 12).map((n: any) => (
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
