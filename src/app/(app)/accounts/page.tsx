"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { money, when } from "@/lib/format";

const REGIONS = ["new-york", "london", "vint-hill", "singapore", "sydney"];

export default function AccountsPage() {
  const [data, setData] = useState<any>(null);
  const [token, setToken] = useState("");
  const [metaApiToken, setMetaApiToken] = useState("");
  const [mt5Login, setMt5Login] = useState("");
  const [mt5Password, setMt5Password] = useState("");
  const [mt5Server, setMt5Server] = useState("");
  const [region, setRegion] = useState("new-york");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const d = await api("/api/accounts").catch(() => null);
    if (d) setData(d);
  }

  useEffect(() => { load(); }, []);

  async function connectDeriv(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await post("/api/accounts", { mode: "deriv", apiToken: token });
      setMessage(`Connection verified. ${res.accounts.length} Deriv account(s) connected: ${res.accounts.map((a: any) => `${a.login} (${a.kind})`).join(", ")}.`);
      setToken("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed");
    } finally {
      setBusy(false);
    }
  }

  async function connectMt5(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await post("/api/accounts", {
        mode: "mt5",
        ...(metaApiToken ? { metaApiToken } : {}),
        mt5Login,
        mt5Password,
        mt5Server,
        region,
      });
      const a = res.account;
      setMessage(`MT5 account connected and verified live: ${a.login} on ${a.server ?? mt5Server} (${a.kind}). Live order routing is now available for this account.`);
      setMetaApiToken("");
      setMt5Password("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "MT5 connection failed");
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
  const platformBridge = bridge === "metaapi";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Trading Accounts</h1>
        <p className="mt-1 text-sm text-slate-400">
          Connections are verified live against the provider before any account is stored. Tokens and MT5 passwords are
          encrypted at rest with AES-256-GCM and are never exposed to the browser after submission.
        </p>
      </div>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Connect MT5 for live trading</h2>
        <p className="mt-2 text-sm text-slate-400">
          {platformBridge
            ? "Enter the same three details you use to log in to MT5 on Deriv. Euaggelion connects the trading bridge for you automatically."
            : "Deriv's API can read your MT5 account data, but placing MT5 orders requires a server-side bridge. Create a free account at app.metaapi.cloud, copy your auth token, and connect with the same MT5 login details you use on Deriv."}
        </p>
        {platformBridge ? (
          <form onSubmit={connectMt5} className="mt-5 grid gap-3 md:grid-cols-3">
            <input
              className="input"
              placeholder="Login ID (e.g. 40841460)"
              aria-label="MT5 Login ID"
              value={mt5Login}
              onChange={(e) => setMt5Login(e.target.value)}
              required
              inputMode="numeric"
              autoComplete="off"
            />
            <input
              type="password"
              className="input"
              placeholder="Password"
              aria-label="MT5 trading password"
              value={mt5Password}
              onChange={(e) => setMt5Password(e.target.value)}
              required
              autoComplete="new-password"
            />
            <input
              className="input"
              placeholder="Server (e.g. Deriv-Demo)"
              aria-label="MT5 server"
              value={mt5Server}
              onChange={(e) => setMt5Server(e.target.value)}
              required
              autoComplete="off"
            />
            <button className="btn-primary md:col-span-3" disabled={busy}>
              {busy ? "Connecting and verifying…" : "Connect MT5 account"}
            </button>
            <details className="md:col-span-3 text-sm text-slate-400">
              <summary className="min-h-[44px] cursor-pointer leading-[44px] text-slate-400 hover:text-slate-200">Advanced options (region, own MetaApi token)</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="text-xs">
                  <span className="label">MetaApi region</span>
                  <select className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
                    {REGIONS.map((r) => (
                      <option key={r} value={r} className="bg-slate-900">{r}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  <span className="label">Your own MetaApi token (optional)</span>
                  <input
                    type="password"
                    className="input"
                    placeholder="Leave empty to use the platform bridge"
                    value={metaApiToken}
                    onChange={(e) => setMetaApiToken(e.target.value)}
                    minLength={8}
                    autoComplete="off"
                  />
                </label>
              </div>
            </details>
          </form>
        ) : (
          <>
            <ol className="mt-3 space-y-1 text-sm text-slate-400">
              <li>1. Create a free account at <span className="text-slate-200">app.metaapi.cloud</span> and copy your auth token.</li>
              <li>2. In your MT5 terminal (or the Deriv dashboard) find your <span className="text-slate-200">MT5 login number</span> and <span className="text-slate-200">server name</span> (e.g. <span className="font-mono text-slate-300">Deriv-Demo</span>).</li>
              <li>3. Use your MT5 <span className="text-slate-200">trading password</span> (master password) — never the investor (read-only) password.</li>
              <li>4. Pick the MetaApi region closest to you. The account is deployed and verified with a live balance check before it is stored.</li>
            </ol>
            <form onSubmit={connectMt5} className="mt-5 grid gap-3 md:grid-cols-2">
              <input
                type="password"
                className="input md:col-span-2"
                placeholder="MetaApi auth token"
                value={metaApiToken}
                onChange={(e) => setMetaApiToken(e.target.value)}
                required
                minLength={8}
                autoComplete="off"
              />
              <input
                className="input"
                placeholder="Login ID (e.g. 40841460)"
                value={mt5Login}
                onChange={(e) => setMt5Login(e.target.value)}
                required
                inputMode="numeric"
                autoComplete="off"
              />
              <input
                type="password"
                className="input"
                placeholder="Password"
                value={mt5Password}
                onChange={(e) => setMt5Password(e.target.value)}
                required
                autoComplete="new-password"
              />
              <input
                className="input"
                placeholder="Server (e.g. Deriv-Demo)"
                value={mt5Server}
                onChange={(e) => setMt5Server(e.target.value)}
                required
                autoComplete="off"
              />
              <select className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {REGIONS.map((r) => (
                  <option key={r} value={r} className="bg-slate-900">{r}</option>
                ))}
              </select>
              <button className="btn-primary md:col-span-2" disabled={busy}>
                {busy ? "Deploying bridge and verifying…" : "Connect MT5 account"}
              </button>
            </form>
            <div className="mt-4 text-xs text-slate-500">
              Tip for the site owner: setting <span className="font-mono">METAAPI_TOKEN</span> in the hosting environment
              turns this into a one-step connection (MT5 login, password, server only) for every user.
            </div>
          </>
        )}
        <div className="mt-4 text-xs text-slate-500">
          Deployment usually takes 10–40 seconds. If the login, password or server name is wrong, the bridge&apos;s actual
          error is shown — no connection is ever simulated.
        </div>
      </section>

      <section className="card p-6">
        <h2 className="font-display text-lg font-semibold text-white">Connect a Deriv account (data &amp; market sync)</h2>
        <ol className="mt-3 space-y-1 text-sm text-slate-400">
          <li>1. Log in to Deriv and open <span className="text-slate-200">Settings → API token</span> (api.deriv.com).</li>
          <li>2. Create a token with <span className="text-slate-200">Read</span> and <span className="text-slate-200">Trade</span> scopes.</li>
          <li>3. Paste only the token below — your Deriv accounts are <span className="text-slate-200">discovered automatically</span> and verified via the Deriv REST API before anything is stored.</li>
        </ol>
        <form onSubmit={connectDeriv} className="mt-5 flex flex-wrap gap-3">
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
                    <div className="mt-1 text-xs text-slate-500">
                      {a.broker ?? "Deriv"} {a.mt5Server ? `· ${a.mt5Server}` : a.server ? `· ${a.server}` : ""} ·{" "}
                      {a.provider === "metaapi_mt5" ? "MetaApi MT5 bridge" : a.provider}
                    </div>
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
        <h2 className="font-display text-lg font-semibold text-white">Order execution</h2>
        <p className="mt-2 text-sm text-slate-400">
          {bridge === "metaapi"
            ? "A deployment-wide MetaApi bridge is configured. Trades on accounts connected via MT5 login details route through their own bridge deployment; everything passes risk checks first."
            : "Order routing uses per-account MT5 bridges. Connect your MT5 login details above to enable live order execution for that account. Until then, account data and market analysis work fully, and approved proposals are recorded but never sent to any broker."}
        </p>
      </section>
    </div>
  );
}
