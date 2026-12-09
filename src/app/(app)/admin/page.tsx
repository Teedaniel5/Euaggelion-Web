"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { when } from "@/lib/format";

export default function AdminPage() {
  const [tab, setTab] = useState<"users" | "strategies" | "logs">("users");
  const [users, setUsers] = useState<any[]>([]);
  const [strategies, setStrategies] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      if (tab === "users") setUsers((await api("/api/admin/users")).users);
      if (tab === "strategies") setStrategies((await api("/api/admin/strategies")).strategies);
      if (tab === "logs") {
        const d = await api("/api/admin/logs");
        setLogs(d.logs);
        setStats(d.stats);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data");
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  async function userAction(userId: string, action: string) {
    setBusy(true);
    try {
      await post("/api/admin/users", { userId, action });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStrategy(strategyId: string, enabled: boolean) {
    setBusy(true);
    try {
      await post("/api/admin/strategies", { strategyId, enabled });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Administration</h1>
        <p className="mt-1 text-sm text-slate-400">
          Platform oversight. Trading credentials are stored encrypted - plaintext passwords are never visible to anyone, including administrators.
        </p>
      </div>

      {stats && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card p-5"><div className="text-[11px] uppercase tracking-wider text-slate-500">Registered users</div><div className="mt-1 font-display text-2xl font-semibold text-white">{stats.userCount}</div></div>
          <div className="card p-5"><div className="text-[11px] uppercase tracking-wider text-slate-500">Enabled strategies</div><div className="mt-1 font-display text-2xl font-semibold text-white">{stats.activeStrategies}</div></div>
          <div className="card p-5"><div className="text-[11px] uppercase tracking-wider text-slate-500">Execution errors logged</div><div className="mt-1 font-display text-2xl font-semibold text-white">{stats.errorCount}</div></div>
        </div>
      )}

      <div className="flex gap-2">
        {(["users", "strategies", "logs"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-xl px-4 py-2 text-sm font-medium capitalize transition ${tab === t ? "bg-gold-500 text-ink-950" : "btn-ghost"}`}>{t}</button>
        ))}
      </div>

      {error && <div className="card border-loss/30 p-4 text-sm text-loss">{error}</div>}

      {tab === "users" && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Plan</th><th>MT5 accounts</th><th>Trades</th><th>Joined</th><th>Actions</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="font-medium text-white">{u.name}</td>
                  <td className="text-slate-300">{u.email}</td>
                  <td><Badge kind={u.role === "ADMIN" ? "gold" : "info"}>{u.role}</Badge></td>
                  <td>{u.subscription?.tier?.replace("_", " ") ?? "—"}</td>
                  <td>{u.accounts?.length ?? 0}</td>
                  <td>{u._count?.trades ?? 0}</td>
                  <td className="text-slate-400">{when(u.createdAt)}</td>
                  <td>
                    <div className="flex gap-2 text-xs">
                      {u.role === "ADMIN"
                        ? <button className="text-slate-400 hover:text-white" onClick={() => userAction(u.id, "remove_admin")} disabled={busy}>Demote</button>
                        : <button className="text-gold-300 hover:underline" onClick={() => userAction(u.id, "make_admin")} disabled={busy}>Make admin</button>}
                      <button className="text-loss hover:underline" onClick={() => userAction(u.id, "delete")} disabled={busy}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "strategies" && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {strategies.map((s) => (
            <div key={s.id} className="card flex items-center justify-between p-5">
              <div>
                <div className="font-medium text-white">{s.name}</div>
                <div className="mt-1 text-xs text-slate-500">Risk: {s.riskLevel}</div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={s.enabled} onChange={(e) => toggleStrategy(s.id, e.target.checked)} disabled={busy} />
                {s.enabled ? "Enabled" : "Disabled"}
              </label>
            </div>
          ))}
        </div>
      )}

      {tab === "logs" && (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Time</th><th>Category</th><th>Action</th><th>User</th><th>Detail</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-slate-400">{when(l.createdAt)}</td>
                  <td><Badge kind={l.category === "BROKER_RESPONSE" ? "warn" : "info"}>{l.category}</Badge></td>
                  <td className="font-mono text-xs text-slate-300">{l.action}</td>
                  <td className="text-slate-400">{l.user?.email ?? "—"}</td>
                  <td className="max-w-md truncate font-mono text-[11px] text-slate-500">{JSON.stringify(l.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
