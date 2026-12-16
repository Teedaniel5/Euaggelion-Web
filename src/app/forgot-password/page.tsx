"use client";

import { useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { post } from "@/lib/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [deliveryOk, setDeliveryOk] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await post("/api/auth/password-reset", { email });
      setMessage(res.message ?? "Request received.");
      setDeliveryOk(Boolean(res.deliveryConfigured));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mx-auto mb-8"><Logo /></Link>
      <div className="card p-8">
        <h1 className="font-display text-2xl font-bold text-white">Reset your password</h1>
        <p className="mt-1 text-sm text-slate-400">Enter the exact email you registered with and we will email you a reset link (valid 60 minutes).</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </div>
          {message && (
            <div className={`rounded-xl px-4 py-3 text-sm ring-1 ${deliveryOk ? "bg-profit/10 text-profit ring-profit/30" : "bg-gold-500/10 text-gold-300 ring-gold-500/30"}`}>
              {message}
            </div>
          )}
          {error && <div className="rounded-xl bg-loss/10 px-4 py-3 text-sm text-loss ring-1 ring-loss/30">{error}</div>}
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Working…" : "Request reset"}</button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-400"><Link href="/login" className="hover:text-gold-300">Back to sign in</Link></p>
      </div>
    </main>
  );
}
