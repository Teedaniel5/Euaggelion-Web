"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/StatCard";
import { api, post } from "@/lib/client";
import { when } from "@/lib/format";

const SUGGESTIONS = [
  "Euaggelion, analyse the current market using my selected strategy.",
  "Look for a strong buying opportunity on Volatility 75.",
  "Only enter trades when all the strategy conditions are satisfied.",
  "Set my maximum risk to 1% per trade.",
  "Stop opening new trades for today.",
  "Close all positions opened by the AI.",
  "Explain why you entered this trade.",
  "Give me a summary of today's trading performance.",
  "Switch to the RSI Reversal strategy.",
];

export default function AssistantPage() {
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState<any>(null);
  const [providerConfigured, setProviderConfigured] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api("/api/assistant").then((d) => {
      setMessages(d.conversation?.messages ?? []);
      setProviderConfigured(d.providerConfigured);
    }).catch(() => {});
    api("/api/risk").then((d) => setContext(d)).catch(() => {});
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content, createdAt: new Date().toISOString() }]);
    setBusy(true);
    try {
      const res = await post("/api/assistant", { message: content });
      setMessages((m) => [...m, res.reply]);
    } catch (err) {
      setMessages((m) => [...m, { role: "assistant", content: `Error: ${err instanceof Error ? err.message : "request failed"}`, meta: {} }]);
    } finally {
      setBusy(false);
    }
  }

  const mode = context?.settings?.operatingMode ?? "ANALYSIS";
  const modeKind = mode === "FULLY_AUTOMATIC" ? "ok" : mode === "SEMI_AUTOMATIC" ? "warn" : "info";

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="card flex h-[calc(100vh-160px)] min-h-[560px] flex-col">
        <div className="flex items-center justify-between border-b border-white/[0.06] p-5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gold-500/10 text-gold-400 ring-1 ring-gold-500/30">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3a6 6 0 016 6v3a6 6 0 01-12 0V9a6 6 0 016-6zM9 21h6" /></svg>
            </div>
            <div>
              <div className="font-display font-semibold text-white">Euaggelion AI</div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className={`h-1.5 w-1.5 rounded-full ${busy ? "bg-gold-400 animate-pulse-soft" : "bg-profit"}`} />
                {busy ? "Analysing…" : "Online"}
              </div>
            </div>
          </div>
          <Badge kind={modeKind as any}>{mode.replace("_", "-")}</Badge>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 && (
            <div className="rounded-2xl border border-white/[0.06] bg-ink-850/60 p-5 text-sm text-slate-400">
              <div className="font-medium text-white">Euaggelion AI is ready.</div>
              <p className="mt-2">Your active strategy and its full rulebook are loaded into my context. I analyse live markets through your strategy&apos;s conditions, prepare risk-checked trade proposals, and only state numbers I can verify from your connected account or the market data feed.</p>
              <p className="mt-2 text-xs text-slate-500">Try a suggested command below, or ask your own question.</p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${m.role === "user" ? "bg-gold-500/15 text-slate-100 ring-1 ring-gold-500/25" : "bg-ink-850 text-slate-200 ring-1 ring-white/[0.06]"}`}>
                {m.content}
                <div className="mt-1.5 text-[10px] text-slate-500">{when(m.createdAt)}</div>
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex justify-start">
              <div className="rounded-2xl bg-ink-850 px-4 py-3 text-sm text-slate-400 ring-1 ring-white/[0.06]">
                <span className="inline-flex gap-1">
                  <span className="h-2 w-2 animate-pulse-soft rounded-full bg-gold-400" />
                  <span className="h-2 w-2 animate-pulse-soft rounded-full bg-gold-400 [animation-delay:200ms]" />
                  <span className="h-2 w-2 animate-pulse-soft rounded-full bg-gold-400 [animation-delay:400ms]" />
                </span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t border-white/[0.06] p-4">
          <div className="flex gap-3">
            <input
              className="input"
              placeholder="Tell Euaggelion AI what to do…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              disabled={busy}
            />
            <button className="btn-primary px-5" onClick={() => send()} disabled={busy || !input.trim()}>
              Send
            </button>
          </div>
          {!providerConfigured && (
            <p className="mt-2 text-xs text-slate-500">LLM provider not configured - deterministic command mode active. Set GEMINI_API_KEY or MISTRAL_API_KEY for full conversational reasoning.</p>
          )}
        </div>
      </div>

      <div className="space-y-5">
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-white">Trading commands</h3>
          <div className="mt-3 space-y-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)} disabled={busy} className="w-full rounded-xl border border-white/[0.06] bg-ink-850/60 px-3 py-2.5 text-left text-xs text-slate-300 transition hover:border-gold-500/40 hover:text-white disabled:opacity-50">
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold text-white">Current AI context</h3>
          <dl className="mt-3 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Operating mode</dt><dd className="text-slate-200">{mode.replace("_", "-")}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Risk / trade</dt><dd className="text-slate-200">{context?.settings?.riskPercentPerTrade ?? "—"}%</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Max daily loss</dt><dd className="text-slate-200">{context?.settings?.maxDailyLossPercent ?? "—"}%</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Trading</dt><dd className={context?.settings?.tradingPaused ? "text-loss" : "text-profit"}>{context?.settings?.tradingPaused ? "Paused" : "Active"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Emergency stop</dt><dd className={context?.settings?.emergencyStop ? "text-loss" : "text-profit"}>{context?.settings?.emergencyStop ? "ACTIVE" : "Off"}</dd></div>
          </dl>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold text-white">Trading account</h3>
          <p className="mt-2 text-xs text-slate-500">The AI reads balances and positions only from your connected Deriv MT5 account and never quotes figures it cannot verify.</p>
          <a href="/accounts" className="mt-3 inline-block text-sm text-gold-300 hover:underline">Manage MT5 connection →</a>
        </div>
      </div>
    </div>
  );
}
