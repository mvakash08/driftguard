"use client";

import type { Finding, Verdict } from "@/lib/types";

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(" ");
}

const VERDICT_STYLE: Record<Verdict, { cls: string; icon: string; label: string }> = {
  GREEN: { cls: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40", icon: "✓", label: "PASS" },
  YELLOW: { cls: "bg-amber-500/15 text-amber-300 ring-amber-400/40", icon: "!", label: "FLAG & LEARN" },
  RED: { cls: "bg-rose-500/15 text-rose-300 ring-rose-400/40", icon: "✕", label: "HOLD & DISPUTE" },
};

export function VerdictBadge({ verdict, size = "sm" }: { verdict: Verdict; size?: "sm" | "lg" }) {
  const s = VERDICT_STYLE[verdict];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full font-semibold ring-1 whitespace-nowrap",
        s.cls,
        size === "lg" ? "px-3.5 py-1.5 text-sm" : "px-2 py-0.5 text-[10px] tracking-wide",
      )}
    >
      <span aria-hidden>{s.icon}</span>
      {size === "lg" ? `${verdict} — ${s.label}` : verdict}
    </span>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={cx("animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Chip({ children, tone = "slate", title }: { children: React.ReactNode; tone?: "slate" | "violet" | "sky" | "amber" | "rose" | "emerald"; title?: string }) {
  const tones = {
    slate: "bg-slate-500/10 text-slate-300 ring-slate-400/20",
    violet: "bg-violet-500/15 text-violet-200 ring-violet-400/30",
    sky: "bg-sky-500/15 text-sky-200 ring-sky-400/30",
    amber: "bg-amber-500/15 text-amber-200 ring-amber-400/30",
    rose: "bg-rose-500/15 text-rose-200 ring-rose-400/30",
    emerald: "bg-emerald-500/15 text-emerald-200 ring-emerald-400/30",
  };
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 whitespace-nowrap", tones[tone])}>
      {children}
    </span>
  );
}

const SOURCE_CHIP: Record<Finding["source"], { tone: "violet" | "slate" | "sky"; label: string; title: string }> = {
  memory: { tone: "violet", label: "◆ from memory", title: "Evidence recalled from Hindsight" },
  invoice: { tone: "slate", label: "document check", title: "Computed from the invoice alone" },
  llm: { tone: "sky", label: "AI note", title: "Observation from the LLM" },
};
export function SourceChip({ source }: { source: Finding["source"] }) {
  const s = SOURCE_CHIP[source];
  return (
    <Chip tone={s.tone} title={s.title}>
      {s.label}
    </Chip>
  );
}

export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cx("rounded-xl border border-white/[0.07] bg-white/[0.025]", className)}>{children}</section>;
}
