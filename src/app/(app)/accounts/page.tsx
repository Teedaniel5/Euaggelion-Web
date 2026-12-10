"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { money, when } from "@/lib/format";

export default function AccountsPage() {
  const [data, setData] = useState<any>(null);
  const [token, setToken] = useState("");
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const d = await api("/api/accounts").catch(() => null);
    if (d) setData(d);
  }

  useEffect(() => { load(); }, []);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await post("/api/accounts", { apiToken: token, accountId: accountId.trim() });
      setMessage(`Connection verified. ${res.accounts.length} MT5 account(s) connected: ${res.accounts.map((a: any) => `${a.login} (${a.kind})`).join(", ")}.`);
      setToken("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(accountId: string) {
    setBusy(true);
    await api("/api/accounts", { method: "DELETE", body: JSON.stringify({ accountId }) }).catch(() => {});
    await load();
    setBusy(false);
  }

  async function sync() {
    setBusy(true);
    await post("/api/accounts/sync").catch(() => {});
    await load();
    setBusy(false);
  }

  const accounts = data?.accounts ?? [];
  const bridge = data?.integrations?.mt5ExecutionBridge;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Deriv MT5 Accounts</h1>
        <p className="mt-1 text-sm text-slate-400">
          Connections are verified live against the Deriv API before any account is stored. API tokens are encrypted at
          rest with AES-256-GCM and are never exposed to the browser after submission.
        </p>
      </div>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Connect a Deriv account</h2>
        <ol className="mt-3 space-y-1 text-sm text-slate-400">
          <li>1. Log in to Deriv and open <span className="text-slate-200">Settings → API token</span>.</li>
          <li>2. Create a token with <span className="text-slate-200">Read</span> and <span className="text-slate-200">Trading information</span> scopes (add <span className="text-slate-200">Trading</span> only if you intend live routing).</li>
          <li>3. Copy your <span className="text-slate-200">Deriv account ID</span> (shown on the Deriv dashboard, e.g. <span className="font-mono">CR12345</span> or an MT5 login).</li>
          <li>4. Paste the account ID and token below. The backend verifies them via the Deriv REST OTP flow (<span className="font-mono text-xs">/accounts/&#123;id&#125;/otp</span>) before storing anything.</li>
        </ol>
        <form onSubmit={connect} className="mt-5 flex flex-wrap gap-3">
          <input
            className="input w-[220px]"
            placeholder="Deriv account ID"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            required
            minLength={4}
            autoComplete="off"
          />
          <input
            type="password"
            className="input flex-1 min-w-[280px]"
            placeholder="Deriv API token (pat_...)"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            minLength={8}
            autoComplete="off"
          />
          <button className="btn-primary" disabled={busy}>{busy ? "Verifying…" : "Verify & connect"}</button>
        </form>
        {message && <div className="mt-4 rounded-xl bg-profit/10 px-4 py-3 text-sm text-profit ring-1 ring-profit/30">{message}</div>}
        {error && <div className="mt-4 rounded-xl bg-loss/10 px-4 py-3 text-sm text-loss ring-1 ring-loss/30">{error}</div>}
        <div className="mt-4 text-xs text-slate-500">
          No connection is simulated. If the token is invalid or the Deriv API is unreachable, you will see the provider&apos;s
          actual error.
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Connected accounts ({accounts.length})</h2>
          <button className="btn-ghost" onClick={sync} disabled={busy}>Sync all</button>
        </div>
        {accounts.length === 0 ? (
          <div className="card p-6 text-sm text-slate-500">
            No accounts connected yet. Demo and real accounts are clearly labelled once connected.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {accounts.map((a: any) => (
              <div key={a.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-white">{a.login}</span>
                      <Badge kind={a.kind === "DEMO" ? "info" : "bad"}>{a.kind}</Badge>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{a.broker ?? "Deriv"} {a.server ? `· ${a.server}` : ""} · {a.provider}</div>
                  </div>
                  <Badge kind={a.status === "CONNECTED" ? "ok" : a.status === "FAILED" ? "bad" : "warn"}>{a.status.replace("_", " ")}</Badge>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div><span className="text-slate-500">Balance</span><div className="font-mono text-white">{money(a.balance, a.currency)}</div></div>
                  <div><span className="text-slate-500">Equity</span><div className="font-mono text-white">{money(a.equity, a.currency)}</div></div>
                  <div><span className="text-slate-500">Margin</span><div className="font-mono text-slate-300">{money(a.margin, a.currency)}</div></div>
                  <div><span className="text-slate-500">Free margin</span><div className="font-mono text-slate-300">{money(a.freeMargin, a.currency)}</div></div>
                </div>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-xs text-slate-500">Last sync {when(a.lastSyncAt)}</span>
                  <button className="text-xs text-loss hover:underline" onClick={() => disconnect(a.id)} disabled={busy}>Disconnect</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Order execution bridge</h2>
        <p className="mt-2 text-sm text-slate-400">
          {bridge === "metaapi"
            ? "The MetaApi MT5 bridge is configured - proposed trades can be routed to your broker after passing risk checks."
            : "No MT5 execution bridge is configured on this deployment. Account data and market analysis work fully; order routing requires configuring a bridge (e.g. MetaApi) via server environment variables. Until then, approved proposals are recorded but never sent to any broker."}
        </p>
      </section>
    </div>
  );
}
