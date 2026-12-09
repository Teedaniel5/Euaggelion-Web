"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { when } from "@/lib/format";

export default function SettingsPage() {
  const [me, setMe] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [current, setCurrent] = useState<any>(null);
  const [payments, setPayments] = useState("not_configured");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const [meData, sub] = await Promise.all([api("/api/auth/me").catch(() => null), api("/api/subscription").catch(() => null)]);
    if (meData) setMe(meData);
    if (sub) { setPlans(sub.plans ?? []); setCurrent(sub.current); setPayments(sub.payments); }
  }

  useEffect(() => { load(); }, []);

  async function choosePlan(tier: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await post("/api/subscription", { tier });
      setMessage(res.subscription ? `Plan set to ${tier.replace("_", " ")}.` : res.error ?? "Done.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Settings &amp; Subscription</h1>
        <p className="mt-1 text-sm text-slate-400">Profile, plan management and integration status.</p>
      </div>

      {message && <div className="card border-gold-500/30 p-4 text-sm text-slate-200">{message}</div>}

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Profile</h2>
        {me && (
          <div className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
            <div><span className="text-slate-500">Name</span><div className="text-white">{me.user.name}</div></div>
            <div><span className="text-slate-500">Email</span><div className="text-white">{me.user.email}</div></div>
            <div><span className="text-slate-500">Role</span><div><Badge kind="info">{me.user.role}</Badge></div></div>
          </div>
        )}
        {me?.integrations && (
          <div className="mt-6 border-t border-white/[0.06] pt-5">
            <h3 className="text-sm font-semibold text-white">Platform integrations</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {[
                { k: "Deriv API (market data + MT5 info)", v: me.integrations.derivApi ? "configured" : "missing" },
                { k: "AI provider (LLM)", v: me.integrations.aiProvider ? "configured" : "deterministic fallback" },
                { k: "MT5 execution bridge", v: me.integrations.mt5ExecutionBridge === "not_configured" ? "not configured" : me.integrations.mt5ExecutionBridge },
                { k: "Payments", v: me.integrations.payments },
              ].map((row) => (
                <div key={row.k} className="rounded-xl border border-white/[0.06] bg-ink-850/60 p-3">
                  <div className="text-slate-500">{row.k}</div>
                  <div className={`mt-1 font-medium ${row.v === "configured" ? "text-profit" : "text-gold-300"}`}>{row.v}</div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">Unconfigured integrations are clearly labelled - the platform never fakes their output.</p>
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center gap-3">
          <h2 className="font-display text-lg font-semibold text-white">Subscription plans</h2>
          {payments === "not_configured" && <Badge kind="warn">Payments not configured</Badge>}
        </div>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((p) => {
            const isCurrent = current?.tier === p.tier;
            return (
              <div key={p.tier} className={`card flex flex-col p-6 ${isCurrent ? "border-gold-500/50" : ""}`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-white">{p.name}</h3>
                  {isCurrent && <Badge kind="gold">Current</Badge>}
                </div>
                <div className="mt-2 font-display text-3xl font-bold text-white">
                  {p.priceMonthly === 0 ? "Free" : `$${p.priceMonthly}`}<span className="text-sm font-normal text-slate-500">{p.priceMonthly ? "/mo" : ""}</span>
                </div>
                <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-400">
                  {p.features.map((f: string) => (
                    <li key={f} className="flex gap-2"><span className="text-gold-400">✓</span>{f}</li>
                  ))}
                </ul>
                <button
                  className={isCurrent ? "btn-ghost mt-5 w-full cursor-default" : "btn-primary mt-5 w-full"}
                  disabled={busy || isCurrent}
                  onClick={() => choosePlan(p.tier)}
                >
                  {isCurrent ? "Active plan" : p.tier === "FREE_TRIAL" ? "Switch to trial" : "Select plan"}
                </button>
              </div>
            );
          })}
        </div>
        {current && (
          <p className="mt-4 text-xs text-slate-500">
            Current plan: {current.tier.replace("_", " ")} · status {current.status}{current.trialEndsAt ? ` · trial ends ${when(current.trialEndsAt)}` : ""}
          </p>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Payment provider architecture is prepared (provider field + external reference on subscriptions) but checkout is
          disabled until a provider such as Stripe is connected. Selecting a paid plan without a provider is rejected and
          your plan stays unchanged.
        </p>
      </section>
    </div>
  );
}
