"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { api, post } from "@/lib/client";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" },
  { href: "/strategies", label: "Strategy Market", icon: "M4 6h16M4 12h16M4 18h10" },
  { href: "/assistant", label: "Euaggelion AI", icon: "M12 3a6 6 0 016 6v3a6 6 0 01-12 0V9a6 6 0 016-6zM9 21h6" },
  { href: "/monitor", label: "Trade Monitor", icon: "M3 3v18h18M7 14l4-4 3 3 5-6" },
  { href: "/risk", label: "Risk Control", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" },
  { href: "/backtest", label: "Backtesting", icon: "M4 4h16v16H4zM4 9h16M9 9v11" },
  { href: "/accounts", label: "MT5 Accounts", icon: "M13 2 L3 14 h7 l-1 8 10-12 h-7 z" },
  { href: "/settings", label: "Settings & Plan", icon: "M12 8a4 4 0 100 8 4 4 0 000-8zM2 12h2m16 0h2M12 2v2m0 16v2" },
];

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
    ? [...NAV, { href: "/admin", label: "Admin Panel", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" }]
    : NAV;

  async function logout() {
    await post("/api/auth/logout").catch(() => {});
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between border-b border-white/[0.06] bg-ink-950/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo size="sm" />
        <button className="btn-ghost px-3 py-1.5" onClick={() => setOpen(!open)} aria-label="Menu">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
      </div>

      <aside className={`fixed inset-y-0 left-0 z-30 w-64 transform border-r border-white/[0.06] bg-ink-900/95 backdrop-blur transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex h-full flex-col p-5 pt-6">
          <Link href="/dashboard" onClick={() => setOpen(false)}><Logo /></Link>
          <nav className="mt-8 flex-1 space-y-1">
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${active ? "bg-gold-500/10 text-gold-300 ring-1 ring-gold-500/20" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>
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
            <div className="mt-2 flex items-center justify-between">
              <span className="badge bg-azure-500/10 text-azure-300 ring-1 ring-azure-500/20">{user.plan.replace("_", " ")}</span>
              <button onClick={logout} className="text-xs text-slate-400 hover:text-loss">Sign out</button>
            </div>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="h-14 lg:hidden" />
    </>
  );
}
