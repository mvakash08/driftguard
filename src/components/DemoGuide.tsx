"use client";

import { useState } from "react";
import type { AnalysisMode } from "@/lib/types";
import type { Decision } from "./InvoiceInbox";
import { cx, Panel } from "./ui";

const NOTE = "GPU market prices rose; accept up to 12% variance from Deccan Compute until Q2";

/** The 60-second judge demo, as clickable steps. */
export function DemoGuide({
  simMonth,
  busy,
  decisions,
  onSimulate,
  onOpen,
}: {
  simMonth: number;
  busy: boolean;
  decisions: Record<string, Decision | undefined>;
  onSimulate: () => void;
  onOpen: (id: string, mode?: AnalysisMode) => void;
}) {
  const [copied, setCopied] = useState(false);
  const seeded = simMonth >= 6;
  const learned = decisions["deccan-2"]?.status === "remembered";
  const steps: Array<{ n: number; title: string; body: React.ReactNode; done: boolean; cta?: { label: string; run: () => void; disabled?: boolean } }> = [
    {
      n: 1,
      title: "Give the agent 6 months of memory",
      body: "Retains 3 signed vendor contracts and Jul → Dec 2026 invoices (INR, GSTIN, HSN/SAC) into Hindsight Cloud, month by month.",
      done: seeded,
      cta: { label: seeded ? "Replay" : busy ? "Retaining…" : "Simulate 6 Months", run: onSimulate, disabled: busy },
    },
    {
      n: 2,
      title: "Stateless vs Hindsight: silent surcharge creep",
      body: (
        <>
          Open Apex Freight’s December invoice. The stateless LLM says <b>valid — math &amp; GST correct</b>. Flip to <b className="text-violet-300">◆ Hindsight</b>: recall()
          surfaces the 3% contract cap and a 3.0 → 7.5% creep, then drafts the dispute email.
        </>
      ),
      done: !!decisions["apex-6"],
      cta: { label: "Open Trap 1 (stateless)", run: () => onOpen("apex-6", "stateless"), disabled: !seeded },
    },
    {
      n: 3,
      title: "Teach it once: Approve & Remember",
      body: (
        <>
          Deccan Compute’s August GPU invoice is +10% over contract (YELLOW). Approve it with a one-line note — retain() stores it as a learned exception:
          <button
            onClick={() => {
              void navigator.clipboard.writeText(NOTE);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="mt-1.5 block w-full rounded-md bg-black/30 px-2 py-1.5 text-left font-mono text-[11px] text-violet-200 hover:bg-black/40"
            title="Copy note"
          >
            {copied ? "✓ copied" : `“${NOTE}” ⧉`}
          </button>
        </>
      ),
      done: learned,
      cta: { label: "Open Deccan Aug invoice", run: () => onOpen("deccan-2", "hindsight"), disabled: !seeded },
    },
    {
      n: 4,
      title: "Watch it get smarter",
      body: "December’s GPU invoice is +9.5%. Stateless flags it; Hindsight recalls your exception and passes it GREEN — no senior staff needed.",
      done: !!decisions["deccan-6"],
      cta: { label: "Open Trap 2", run: () => onOpen("deccan-6", "hindsight"), disabled: !seeded },
    },
    {
      n: 5,
      title: "Duplicate one-time fee",
      body: "Telangana Cloud re-bills November’s ₹15,000 migration milestone under a new invoice number. Only memory can see it.",
      done: !!decisions["tcs-6"],
      cta: { label: "Open Trap 3", run: () => onOpen("tcs-6", "hindsight"), disabled: !seeded },
    },
    {
      n: 6,
      title: "Real PDF upload",
      body: "Drop any text-based GST invoice PDF on the left (or download a sample). It is parsed server-side and analysed with the same memory.",
      done: false,
    },
  ];

  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="mb-6">
        <div className="text-[11px] font-semibold uppercase tracking-widest text-violet-300">HackWithHyderabad 4.0 · Hindsight memory</div>
        <h1 className="mt-1 text-2xl font-bold leading-tight text-white">
          AP systems don’t lose money on bad math.
          <br />
          <span className="bg-gradient-to-r from-violet-300 to-fuchsia-300 bg-clip-text text-transparent">They lose it because they have no memory.</span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Amazon lost $19M to padded vendor invoices; Google &amp; Facebook lost $120M to a fake hardware supplier. DriftGuard is an accounts payable agent for Indian SMBs that
          remembers every contract, invoice and human decision in <b className="text-slate-200">Hindsight</b> — catching silent price creep, duplicate fees and GST errors while learning
          the exceptions your finance team approves.
        </p>
      </div>
      <div className="space-y-2.5">
        {steps.map((s) => (
          <Panel key={s.n} className={cx("flex gap-4 p-4", s.done && "opacity-70")}>
            <div
              className={cx(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                s.done ? "bg-emerald-500/20 text-emerald-300" : "bg-violet-500/20 text-violet-200",
              )}
            >
              {s.done ? "✓" : s.n}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white">{s.title}</div>
              <div className="mt-0.5 text-xs leading-relaxed text-slate-400">{s.body}</div>
            </div>
            {s.cta && (
              <button
                onClick={s.cta.run}
                disabled={s.cta.disabled}
                className="h-fit shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-40"
              >
                {s.cta.label}
              </button>
            )}
          </Panel>
        ))}
      </div>
      <p className="mt-4 text-center text-[11px] text-slate-500">
        Verdicts: <span className="text-emerald-300">GREEN pass</span> · <span className="text-amber-300">YELLOW flag &amp; learn</span> ·{" "}
        <span className="text-rose-300">RED hold &amp; dispute</span>. All data is synthetic.
      </p>
    </div>
  );
}
