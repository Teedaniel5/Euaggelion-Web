export function StatCard({ label, value, note, tone = "default" }: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  tone?: "default" | "profit" | "loss" | "gold";
}) {
  const toneClass =
    tone === "profit" ? "text-profit" : tone === "loss" ? "text-loss" : tone === "gold" ? "text-gold-300" : "text-white";
  return (
    <div className="card p-5">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`mt-1.5 font-display text-2xl font-semibold ${toneClass}`}>{value}</div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </div>
  );
}

export function Badge({ kind, children }: { kind: "ok" | "warn" | "bad" | "info" | "gold"; children: React.ReactNode }) {
  const map = {
    ok: "bg-profit/10 text-profit ring-1 ring-profit/30",
    warn: "bg-gold-500/10 text-gold-300 ring-1 ring-gold-500/30",
    bad: "bg-loss/10 text-loss ring-1 ring-loss/30",
    info: "bg-azure-500/10 text-azure-300 ring-1 ring-azure-500/30",
    gold: "bg-gold-500/10 text-gold-300 ring-1 ring-gold-500/30",
  } as const;
  return <span className={`badge ${map[kind]}`}>{children}</span>;
}
