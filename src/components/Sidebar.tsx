"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { api, post } from "@/lib/client";

const NAV = [
  { href: "/dashboard", label: "Dashboard", short: "Home", icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" },
  { href: "/strategies", label: "Strategy Market", short: "Strategies", icon: "M4 6h16M4 12h16M4 18h10" },
  { href: "/assistant", label: "Euaggelion AI", short: "AI", icon: "M12 3a6 6 0 016 6v3a6 6 0 01-12 0V9a6 6 0 016-6zM9 21h6" },
  { href: "/monitor", label: "Trade Monitor", short: "Trades", icon: "M3 3v18h18M7 14l4-4 3 3 5-6" },
  { href: "/accounts", label: "MT5 Accounts", short: "Accounts", icon: "M13 2 L3 14 h7 l-1 8 10-12 h-7 z" },
  { href: "/risk", label: "Risk Control", short: "Risk", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" },
  { href: "/backtest", label: "Backtesting", short: "Backtest", icon: "M4 4h16v16H4zM4 9h16M9 9v11" },
  { href: "/settings", label: "Settings & Plan", short: "Settings", icon: "M12 8a4 4 0 100 8 4 4 0 000-8zM2 12h2m16 0h2M12 2v2m0 16v2" },
];

const BOTTOM_NAV = NAV.slice(0, 5);

export function Sidebar({ user }: { user: { name: string; email: string; role: string; plan: string } }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const load = () => api("/api/notifications").then((d) => setUnread(d.unread ?? 0)).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  const nav = user.role === "ADMIN"
    ? [...NAV, { href: "/admin", label: "Admin Panel", short: "Admin", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" }]
    : NAV;

  async function logout() {
    await post("/api/auth/logout").catch(() => {});
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Mobile top bar with hamburger */}
      <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between border-b border-white/[0.06] bg-ink-950/90 px-4 py-2 backdrop-blur lg:hidden">
        <Logo size="sm" />
        <button
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-200 transition hover:bg-white/[0.06]"
          onClick={() => setOpen(!open)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={open ? "M6 6l12 12M18 6L6 18" : "M4 6h16M4 12h16M4 18h16"} /></svg>
        </button>
      </div>

      <aside className={`fixed inset-y-0 left-0 z-30 w-72 max-w-[85vw] transform border-r border-white/[0.06] bg-ink-900/95 backdrop-blur transition-transform lg:w-64 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex h-full flex-col p-5 pb-6 pt-6">
          <Link href="/dashboard" onClick={() => setOpen(false)}><Logo /></Link>
          <nav className="mt-8 flex-1 space-y-1">
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${active ? "bg-gold-500/10 text-gold-300 ring-1 ring-gold-500/20" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>
                  <span className="flex-1">{item.label}</span>
                  {item.href === "/monitor" && unread > 0 && (
                    <span className="rounded-full bg-gold-500 px-1.5 py-0.5 text-[10px] font-bold text-ink-950">{unread}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="rounded-xl border border-white/[0.06] bg-ink-850/70 p-4">
            <div className="text-sm font-medium text-white">{user.name}</div>
            <div className="truncate text-xs text-slate-500">{user.email}</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="badge bg-azure-500/10 text-azure-300 ring-1 ring-azure-500/20">{user.plan.replace("_", " ")}</span>
              <button onClick={logout} className="min-h-[44px] px-2 text-xs text-slate-400 hover:text-loss">Sign out</button>
            </div>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="h-[60px] lg:hidden" />

      {/* Mobile bottom navigation */}
      <nav className="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-ink-950/95 pt-1 backdrop-blur lg:hidden" aria-label="Primary">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {BOTTOM_NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium transition ${active ? "text-gold-300" : "text-slate-500 hover:text-slate-300"}`}
                aria-current={active ? "page" : undefined}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>
                <span className="truncate">{item.short}</span>
                {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-gold-500" />}
                {item.href === "/monitor" && unread > 0 && (
                  <span className="absolute right-2 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-500 px-1 text-[9px] font-bold text-ink-950">{unread}</span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
