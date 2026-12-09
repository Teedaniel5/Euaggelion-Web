"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";

const FIELDS = [
  { key: "riskPercentPerTrade", label: "Risk per trade (%)", min: 0.1, max: 100, step: 0.1 },
  { key: "maxDailyLossPercent", label: "Max daily loss (%)", min: 0.5, max: 100, step: 0.5 },
  { key: "maxTradesPerDay", label: "Max trades per day", min: 1, max: 500, step: 1 },
  { key: "maxSimultaneousPositions", label: "Max simultaneous positions", min: 1, max: 50, step: 1 },
  { key: "maxLotSize", label: "Max lot size", min: 0.01, max: 100, step: 0.01 },
  { key: "maxDrawdownPercent", label: "Max account drawdown (%)", min: 1, max: 100, step: 1 },
  { key: "sessionStartHour", label: "Session start hour (0-23)", min: 0, max: 23, step: 1 },
  { key: "sessionEndHour", label: "Session end hour (1-24)", min: 1, max: 24, step: 1 },
];

export default function RiskPage() {
  const [settings, setSettings] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAuto, setConfirmAuto] = useState(false);

  useEffect(() => {
    api("/api/risk").then((d) => { setSettings(d.settings); setPlan(d.plan); }).catch(() => {});
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const patch: any = {};
      for (const f of FIELDS) patch[f.key] = Number(settings[f.key]);
      patch.requireStopLoss = Boolean(settings.requireStopLoss);
      patch.requireTakeProfit = Boolean(settings.requireTakeProfit);
      const res = await api("/api/risk", { method: "PUT", body: JSON.stringify(patch) });
      setSettings(res.settings);
      setMessage("Risk limits saved. The AI is hard-blocked by these values on every trade.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function action(name: string, extra?: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await post("/api/risk/actions", { action: name, ...extra });
      setMessage(res.message ?? "Done.");
      const d = await api("/api/risk");
      setSettings(d.settings);
      setPlan(d.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return <div className="text-sm text-slate-500">Loading risk controls…</div>;

  const mode = settings.operatingMode;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Risk Control Centre</h1>
        <p className="mt-1 text-sm text-slate-400">Deterministic limits enforced on every order. The AI cannot override any value on this page.</p>
      </div>

      {message && <div className="card border-profit/30 p-4 text-sm text-profit">{message}</div>}
      {error && <div className="card border-loss/30 p-4 text-sm text-loss">{error}</div>}

      <section className="card border-loss/20 p-6">
        <h2 className="font-display text-lg font-semibold text-white">Emergency controls</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-danger" onClick={() => action("emergency_stop")} disabled={busy || settings.emergencyStop}>Emergency stop - halt all AI trading</button>
          <button className="btn-ghost" onClick={() => action("pause")} disabled={busy || settings.tradingPaused}>Pause AI trading</button>
          <button className="btn-ghost" onClick={() => action("close_all")} disabled={busy}>Close AI-managed positions</button>
          {(settings.emergencyStop || settings.tradingPaused) && (
            <button className="btn-primary" onClick={() => action("resume")} disabled={busy}>Resume trading</button>
          )}
        </div>
        <div className="mt-4 flex gap-3 text-xs">
          <Badge kind={settings.emergencyStop ? "bad" : "ok"}>Emergency stop: {settings.emergencyStop ? "ACTIVE" : "off"}</Badge>
          <Badge kind={settings.tradingPaused ? "warn" : "ok"}>Trading: {settings.tradingPaused ? "PAUSED" : "active"}</Badge>
        </div>
      </section>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Operating mode</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {[
            { v: "ANALYSIS", t: "Analysis", d: "AI analyses and recommends. Execution fully locked." },
            { v: "SEMI_AUTOMATIC", t: "Semi-automatic", d: "AI proposes; you approve every trade before execution." },
            { v: "FULLY_AUTOMATIC", t: "Fully automatic", d: "AI executes within your risk limits. Requires explicit confirmation." },
          ].map((m) => (
            <div key={m.v} className={`rounded-xl border p-4 ${mode === m.v ? "border-gold-500/50 bg-gold-500/5" : "border-white/10"}`}>
              <div className="flex items-center justify-between">
                <div className="font-medium text-white">{m.t}</div>
                {mode === m.v && <Badge kind="gold">Current</Badge>}
              </div>
              <p className="mt-2 text-xs text-slate-400">{m.d}</p>
              <button
                className={`mt-3 w-full rounded-lg px-3 py-2 text-xs font-semibold transition ${mode === m.v ? "cursor-default bg-white/[0.05] text-slate-400" : "btn-ghost py-2"}`}
                disabled={busy || mode === m.v}
                onClick={() => action("set_mode", { operatingMode: m.v })}
              >
                {mode === m.v ? "Active" : "Switch to this mode"}
              </button>
            </div>
          ))}
        </div>
        {mode === "FULLY_AUTOMATIC" && (
          <div className="mt-4 rounded-xl bg-loss/10 p-4 text-xs text-slate-300 ring-1 ring-loss/25">
            Fully automatic mode is enabled (confirmed {settings.fullAutomationConfirmedAt ? new Date(settings.fullAutomationConfirmedAt).toLocaleString() : "earlier"}). The AI will execute trades automatically only while every risk check passes.
          </div>
        )}
        {!plan?.fullAuto && (
          <p className="mt-4 text-xs text-slate-500">Your {plan?.name} plan does not include semi/full automation. Upgrade in Settings &amp; Plan.</p>
        )}
      </section>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Risk limits</h2>
        <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="label">{f.label}</label>
              <input
                type="number"
                className="input"
                min={f.min}
                max={f.max}
                step={f.step}
                value={settings[f.key]}
                onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={settings.requireStopLoss} onChange={(e) => setSettings({ ...settings, requireStopLoss: e.target.checked })} />
            Every trade must carry a stop-loss
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={settings.requireTakeProfit} onChange={(e) => setSettings({ ...settings, requireTakeProfit: e.target.checked })} />
            Every trade must carry a take-profit
          </label>
        </div>
        <button className="btn-primary mt-6" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save risk limits"}</button>
      </section>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Daily loss &amp; equity protection</h2>
        <p className="mt-2 text-sm text-slate-400">
          When today&apos;s realized loss reaches {settings.maxDailyLossPercent}% of balance, or account drawdown reaches {settings.maxDrawdownPercent}%, the risk engine blocks all new AI trades automatically and notifies you.
        </p>
        {mode === "FULLY_AUTOMATIC" && !confirmAuto && (
          <div className="mt-4 rounded-xl bg-gold-500/5 p-4 text-xs text-slate-400 ring-1 ring-gold-500/20">
            Full automation must be explicitly confirmed by the account owner. Confirmation is recorded with a timestamp in the audit log.
          </div>
        )}
        {mode === "FULLY_AUTOMATIC" && (
          <button className="btn-ghost mt-4" onClick={() => action("confirm_full_automation")} disabled={busy}>
            Re-confirm full automation (account owner)
          </button>
        )}
      </section>
    </div>
  );
}
