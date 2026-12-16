"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Logo } from "@/components/Logo";
import { api } from "@/lib/client";

function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = password.length >= 8 && password === confirm && token.length >= 10;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/password-reset", { method: "PUT", body: JSON.stringify({ token, password }) });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card p-8 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Password updated</h1>
        <p className="mt-2 text-sm text-slate-400">Your password has been changed and all old sessions were signed out.</p>
        <Link href="/login" className="btn-primary mt-6 w-full">Sign in with your new password</Link>
      </div>
    );
  }

  if (token.length < 10) {
    return (
      <div className="card p-8 text-center">
        <h1 className="font-display text-xl font-bold text-white">Reset link missing or malformed</h1>
        <p className="mt-2 text-sm text-slate-400">
          Open the reset link from your email, or request a new one below. Links expire after 60 minutes.
        </p>
        <Link href="/forgot-password" className="btn-primary mt-6 w-full">Request a new reset link</Link>
      </div>
    );
  }

  return (
    <div className="card p-8">
      <h1 className="font-display text-2xl font-bold text-white">Choose a new password</h1>
      <p className="mt-1 text-sm text-slate-400">At least 8 characters. All existing sessions will be signed out.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label className="label" htmlFor="password">New password</label>
          <input
            id="password"
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm new password</label>
          <input
            id="confirm"
            type="password"
            className="input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
          {confirm.length > 0 && password !== confirm && (
            <p className="mt-1 text-xs text-loss">Passwords do not match.</p>
          )}
        </div>
        {error && <div className="rounded-xl bg-loss/10 px-4 py-3 text-sm text-loss ring-1 ring-loss/30">{error}</div>}
        <button type="submit" className="btn-primary w-full" disabled={busy || !valid}>
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mx-auto mb-8"><Logo /></Link>
      <Suspense fallback={<div className="card p-8 text-center text-sm text-slate-400">Loading…</div>}>
        <ResetForm />
      </Suspense>
    </main>
  );
}
