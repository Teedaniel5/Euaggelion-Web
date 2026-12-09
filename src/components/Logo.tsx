export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg";
  return (
    <div className="flex items-center gap-3">
      <div className={`${dims} relative grid place-items-center rounded-xl bg-gradient-to-br from-gold-400 via-gold-500 to-gold-600 shadow-glow`}>
        <svg viewBox="0 0 24 24" className="h-3/5 w-3/5 text-ink-950" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19 L9 12 L13 15 L20 5" />
          <path d="M15 5 h5 v5" />
        </svg>
      </div>
      <div className="leading-tight">
        <div className={`font-display font-bold tracking-tight text-white ${text}`}>
          Euaggelion <span className="text-gold-400">AI</span>
        </div>
        {size !== "sm" && <div className="text-[10px] uppercase tracking-[0.25em] text-slate-500">Trading Terminal</div>}
      </div>
    </div>
  );
}
