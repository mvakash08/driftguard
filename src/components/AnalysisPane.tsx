"use client";

import { useEffect, useState } from "react";
import type { AnalysisMode, AnalysisResult, Invoice } from "@/lib/types";
import { fmtDate, inr } from "@/lib/format";
import { CreepChart } from "./CreepChart";
import type { Decision } from "./InvoiceInbox";
import { Chip, cx, Panel, SourceChip, Spinner, VerdictBadge } from "./ui";

export type FeedbackAction = "approve" | "approve_remember" | "hold";

interface Props {
  invoice: Invoice;
  mode: AnalysisMode;
  compare: boolean;
  results: Partial<Record<AnalysisMode, AnalysisResult>>;
  loading: Partial<Record<AnalysisMode, boolean>>;
  errors: Partial<Record<AnalysisMode, string>>;
  decision?: Decision;
  deciding: FeedbackAction | null;
  simMonth: number;
  onMode: (m: AnalysisMode) => void;
  onCompare: (c: boolean) => void;
  onRun: (m: AnalysisMode) => void;
  onDecide: (action: FeedbackAction, note?: string) => void;
}

export function AnalysisPane(p: Props) {
  const { invoice: inv } = p;
  // Snapshot the email when opened so later result refreshes never close the drawer.
  const [email, setEmail] = useState<AnalysisResult["disputeEmail"] | null>(null);
  useEffect(() => setEmail(null), [inv.id]);
  const hs = p.results.hindsight;
  const openEmail = () => hs?.disputeEmail && setEmail(hs.disputeEmail);

  return (
    <div className="relative mx-auto max-w-5xl space-y-4 p-5">
      <InvoiceHeader inv={inv} />

      {/* Hero toggle */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl bg-white/[0.04] p-1 ring-1 ring-white/10" role="tablist" aria-label="Analysis mode">
          {(
            [
              ["stateless", "Stateless LLM", "Sees only this PDF"],
              ["hindsight", "◆ Hindsight Memory", "Contract + 6-month history + learned exceptions"],
            ] as const
          ).map(([m, label, sub]) => (
            <button
              key={m}
              role="tab"
              aria-selected={!p.compare && p.mode === m}
              onClick={() => {
                p.onCompare(false);
                p.onMode(m);
              }}
              className={cx(
                "rounded-lg px-4 py-2 text-left transition",
                !p.compare && p.mode === m
                  ? m === "hindsight"
                    ? "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-900/40"
                    : "bg-slate-600 text-white"
                  : "text-slate-400 hover:text-slate-200",
              )}
            >
              <div className="text-sm font-semibold">{label}</div>
              <div className="text-[10px] opacity-80">{sub}</div>
            </button>
          ))}
        </div>
        <button
          onClick={() => p.onCompare(!p.compare)}
          className={cx(
            "rounded-lg px-3 py-2 text-xs font-medium ring-1 transition",
            p.compare ? "bg-white/10 text-white ring-white/30" : "text-slate-300 ring-white/10 hover:bg-white/5",
          )}
        >
          ⇆ Side-by-side
        </button>
      </div>

      {p.compare ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {(["stateless", "hindsight"] as const).map((m) => (
            <ResultSlot key={m} {...p} m={m} compact onOpenEmail={openEmail} />
          ))}
        </div>
      ) : (
        <ResultSlot {...p} m={p.mode} onOpenEmail={openEmail} />
      )}

      {email && <DisputeDrawer email={email} invoiceNo={inv.invoiceNo} onClose={() => setEmail(null)} />}
    </div>
  );
}

function InvoiceHeader({ inv }: { inv: Invoice }) {
  const [open, setOpen] = useState(true);
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-white">{inv.vendorName}</h2>
            {inv.source === "upload" && <Chip tone="sky">from PDF</Chip>}
            {inv.scenario?.label && <Chip tone={inv.scenario.role === "trap" ? "rose" : "amber"}>{inv.scenario.label}</Chip>}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-400">
            {inv.invoiceNo} · {fmtDate(inv.date)} · GSTIN {inv.vendorGstin}
            {inv.poReference ? ` · ${inv.poReference}` : ""}
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-semibold tabular-nums text-white">{inr(inv.total)}</div>
          <button onClick={() => setOpen(!open)} className="text-[11px] text-slate-400 hover:text-slate-200">
            {open ? "Hide" : "Show"} line items
          </button>
        </div>
      </div>
      {open && (
        <div className="overflow-x-auto border-t border-white/[0.06] px-4 pb-3">
          <table className="w-full text-xs">
            <thead className="text-slate-500">
              <tr className="text-left">
                <th className="py-2 pr-3 font-medium">Description</th>
                <th className="py-2 pr-3 font-medium">HSN/SAC</th>
                <th className="py-2 pr-3 text-right font-medium">Qty</th>
                <th className="py-2 pr-3 text-right font-medium">Rate</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {inv.lineItems.map((l, i) => (
                <tr key={i} className="border-t border-white/[0.04]">
                  <td className="py-1.5 pr-3">{l.description}</td>
                  <td className="py-1.5 pr-3 font-mono text-slate-400">{l.hsnSac}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{l.quantity}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{inr(l.unitRate)}</td>
                  <td className="py-1.5 text-right tabular-nums">{inr(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-slate-400">
              <tr className="border-t border-white/10">
                <td colSpan={4} className="pt-2 text-right">
                  Taxable value · {inv.igst > 0 ? `IGST ${inr(inv.igst)}` : `CGST ${inr(inv.cgst)} + SGST ${inr(inv.sgst)}`}
                </td>
                <td className="pt-2 text-right tabular-nums">{inr(inv.subtotal)}</td>
              </tr>
            </tfoot>
          </table>
          {inv.notes && <div className="mt-2 text-[11px] italic text-slate-500">Vendor note: “{inv.notes}”</div>}
        </div>
      )}
    </Panel>
  );
}

function ResultSlot(p: Props & { m: AnalysisMode; compact?: boolean; onOpenEmail: () => void }) {
  const r = p.results[p.m];
  const busy = p.loading[p.m];
  const err = p.errors[p.m];
  const isHs = p.m === "hindsight";

  if (busy || (!r && !err)) {
    return (
      <Panel className={cx("p-6", isHs && "ring-1 ring-violet-500/20")}>
        <div className="flex items-center gap-3 text-sm text-slate-300">
          <Spinner className={cx("h-5 w-5", isHs ? "text-violet-300" : "text-slate-400")} />
          {isHs ? (
            <span>
              <b className="text-violet-200">recall()</b> × 3 from Hindsight → rules engine → LLM verdict…
            </span>
          ) : (
            <span>Stateless LLM reading this invoice in isolation…</span>
          )}
        </div>
        {!busy && (
          <button onClick={() => p.onRun(p.m)} className="mt-3 text-xs text-violet-300 underline">
            Run analysis
          </button>
        )}
      </Panel>
    );
  }
  if (err || !r) {
    return (
      <Panel className="p-5">
        <div className="text-sm text-rose-300">⚠ {err}</div>
        <button onClick={() => p.onRun(p.m)} className="mt-3 rounded-md bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15">
          Retry
        </button>
      </Panel>
    );
  }
  return <ResultCard {...p} r={r} />;
}

function ResultCard(p: Props & { m: AnalysisMode; r: AnalysisResult; compact?: boolean; onOpenEmail: () => void }) {
  const { r } = p;
  const isHs = r.mode === "hindsight";
  const [showRecall, setShowRecall] = useState(false);
  const recalls = r.ops.filter((o) => o.op === "recall");
  const recallMs = recalls.length ? Math.max(...recalls.map((o) => o.ms)) : 0;
  const issues = r.findings.filter((f) => f.severity !== "info" || f.code === "EXCEPTION_APPLIED");
  const passes = r.findings.filter((f) => f.severity === "info" && f.code !== "EXCEPTION_APPLIED");
  const showActions = !p.compact || isHs;

  return (
    <Panel className={cx("fade-up overflow-hidden", isHs ? "ring-1 ring-violet-500/30" : "")}>
      <div className={cx("border-b border-white/[0.06] px-5 py-4", isHs ? "bg-gradient-to-r from-violet-500/[0.08] to-transparent" : "bg-white/[0.02]")}>
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
          <span className={cx("font-semibold uppercase tracking-wider", isHs ? "text-violet-300" : "text-slate-300")}>
            {isHs ? "◆ Hindsight mode" : "Stateless mode"}
          </span>
          <span>·</span>
          {isHs ? (
            <Chip tone="violet" title="Vendor-scoped recall() calls run in parallel">
              recall() ×{recalls.length} · {recalls.filter((o) => o.ok).length ? `${r.recalled.length} memories · ${(recallMs / 1000).toFixed(1)}s` : "unavailable"}
            </Chip>
          ) : (
            <Chip>no memory · document only</Chip>
          )}
          {r.mentalModelUsed && <Chip tone="violet">reflect() model · {r.mentalModelUsed}</Chip>}
          <Chip tone={r.llm.provider === "none" ? "amber" : "sky"} title={r.llm.fallbackReason}>
            {r.llm.provider === "none" ? "rules-only (LLMs unavailable)" : `${r.llm.provider} · ${r.llm.model.replace("openai/", "")} · ${(r.llm.ms / 1000).toFixed(1)}s`}
          </Chip>
          {r.llm.fallbackReason && r.llm.provider !== "none" && (
            <Chip tone="amber" title={r.llm.fallbackReason}>
              ↯ fallback used
            </Chip>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <VerdictBadge verdict={r.verdict} size="lg" />
          {r.amountAtRisk > 0 && (
            <span className="text-sm text-slate-300">
              <span className="font-semibold tabular-nums text-white">{inr(r.amountAtRisk)}</span> at risk
            </span>
          )}
        </div>
        <h3 className="mt-2.5 text-base font-semibold text-white">{r.headline}</h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">{r.summary}</p>
      </div>

      <div className="space-y-3 px-5 py-4">
        {r.appliedExceptions.length > 0 && (
          <div className="rounded-lg bg-violet-500/10 p-3 ring-1 ring-violet-400/30">
            <div className="text-xs font-semibold text-violet-200">◆ Learned from your earlier decision</div>
            {r.appliedExceptions.map((e, i) => (
              <div key={i} className="mt-1 text-xs text-violet-100/90">
                “{e.note}” — approved {fmtDate(e.approvedOn)}, allows up to +{e.maxVariancePct}% on {e.appliesTo}
                {e.validUntil ? ` until ${fmtDate(e.validUntil)}` : ""}.
              </div>
            ))}
          </div>
        )}

        {r.surchargeTrend && r.surchargeCap !== undefined && (
          <div>
            <div className="mb-1 text-xs font-medium text-slate-300">Fuel surcharge recalled from memory, by invoice</div>
            <CreepChart points={r.surchargeTrend} cap={r.surchargeCap} />
          </div>
        )}

        {issues.length > 0 && (
          <ul className="space-y-2">
            {issues.map((f, i) => (
              <li key={i} className="flex gap-2.5">
                <span
                  className={cx(
                    "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold",
                    f.code === "EXCEPTION_APPLIED"
                      ? "bg-violet-500/30 text-violet-100"
                      : f.severity === "critical"
                        ? "bg-rose-500/30 text-rose-100"
                        : f.severity === "warn"
                          ? "bg-amber-500/30 text-amber-100"
                          : "bg-slate-500/30 text-slate-200",
                  )}
                  aria-label={f.severity}
                >
                  {f.code === "EXCEPTION_APPLIED" ? "◆" : f.severity === "critical" ? "✕" : f.severity === "warn" ? "!" : "i"}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-medium text-slate-100">{f.title}</span>
                    <SourceChip source={f.source} />
                  </div>
                  <div className="text-xs leading-relaxed text-slate-400">{f.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {passes.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {passes.map((f, i) => (
              <Chip key={i} tone="emerald" title={f.detail}>
                ✓ {f.title}
              </Chip>
            ))}
          </div>
        )}

        {isHs && r.recalled.length > 0 && (
          <div>
            <button onClick={() => setShowRecall(!showRecall)} className="text-xs text-violet-300 hover:text-violet-200">
              {showRecall ? "▾" : "▸"} Evidence: {r.recalled.length} memories returned by recall()
            </button>
            {showRecall && (
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-lg bg-black/20 p-2">
                {r.recalled.map((m) => (
                  <li key={m.id} className="text-[11px] leading-snug text-slate-300">
                    <span className="mr-1 text-violet-300">[{m.kind ?? m.type}]</span>
                    {m.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!isHs && !p.compact && (
          <div className="rounded-lg bg-white/[0.03] p-3 text-xs text-slate-400">
            A stateless checker can only verify arithmetic and GST on this one document. Switch to <b className="text-violet-300">◆ Hindsight Memory</b> to
            check it against the vendor’s contract, 6-month history and your past decisions.
          </div>
        )}
      </div>

      {showActions && <ActionBar {...p} />}
    </Panel>
  );
}

function ActionBar(p: Props & { r: AnalysisResult; onOpenEmail: () => void }) {
  const { r, decision, deciding } = p;
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [p.invoice.id]);

  if (decision) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-black/20 px-5 py-3 text-xs text-slate-300">
        <span>
          {decision.status === "held" ? "⛔ Payment held · dispute drafted" : decision.status === "remembered" ? "◆ Approved & remembered" : "✓ Approved for payment"}
          {decision.note ? ` — “${decision.note}”` : ""} · written to Hindsight via retain()
        </span>
        {decision.status === "held" && r.disputeEmail && (
          <button onClick={p.onOpenEmail} className="rounded-md bg-white/10 px-2.5 py-1 text-white hover:bg-white/15">
            View dispute email
          </button>
        )}
      </div>
    );
  }
  const busy = deciding !== null;
  return (
    <div className="space-y-2 border-t border-white/[0.06] bg-black/20 px-5 py-3">
      {r.verdict === "YELLOW" && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder={'One-line note, e.g. "GPU market prices rose; accept up to 12% variance until Q2"'}
            className="flex-1 rounded-lg bg-white/[0.05] px-3 py-2 text-sm text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:outline-none focus:ring-violet-400/60"
          />
          <button
            disabled={busy || !note.trim()}
            onClick={() => p.onDecide("approve_remember", note.trim())}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-900/40 hover:brightness-110 disabled:opacity-50"
          >
            {deciding === "approve_remember" ? <Spinner /> : "◆"} Approve &amp; Remember
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {r.verdict === "GREEN" && (
          <button
            disabled={busy}
            onClick={() => p.onDecide("approve")}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {deciding === "approve" ? <Spinner /> : "✓"} Approve &amp; Pay
          </button>
        )}
        {r.verdict === "RED" && (
          <button
            disabled={busy}
            onClick={() => {
              p.onDecide("hold");
              p.onOpenEmail();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {deciding === "hold" ? <Spinner /> : "✉"} Hold &amp; Draft Dispute Email
          </button>
        )}
        {r.verdict !== "RED" && (
          <button disabled={busy} onClick={() => p.onDecide("hold")} className="rounded-lg px-3 py-2 text-xs text-slate-300 ring-1 ring-white/10 hover:bg-white/5 disabled:opacity-50">
            {deciding === "hold" ? "Holding…" : "Hold payment"}
          </button>
        )}
        {r.verdict === "RED" && (
          <button disabled={busy} onClick={() => p.onDecide("approve")} className="rounded-lg px-3 py-2 text-xs text-slate-400 ring-1 ring-white/10 hover:bg-white/5 disabled:opacity-50">
            Override &amp; pay
          </button>
        )}
        <span className="ml-auto text-[10px] text-slate-500">Every decision is retained to Hindsight</span>
      </div>
    </div>
  );
}

function DisputeDrawer({ email, invoiceNo, onClose }: { email: { to: string; subject: string; body: string }; invoiceNo: string; onClose: () => void }) {
  const [to, setTo] = useState(email.to);
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(`To: ${to}\nSubject: ${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="fade-up flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#0d111b] shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Vendor dispute email">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <div className="text-sm font-semibold text-white">✉ Vendor dispute email</div>
            <div className="text-[11px] text-slate-400">Drafted from recalled evidence for {invoiceNo}. Review before sending.</div>
          </div>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <label className="block text-[11px] text-slate-400">
            To
            <input value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-md bg-white/5 px-3 py-2 text-sm text-white ring-1 ring-white/10 focus:outline-none focus:ring-violet-400/60" />
          </label>
          <label className="block text-[11px] text-slate-400">
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-md bg-white/5 px-3 py-2 text-sm text-white ring-1 ring-white/10 focus:outline-none focus:ring-violet-400/60" />
          </label>
          <label className="block text-[11px] text-slate-400">
            Body
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={18}
              className="mt-1 w-full rounded-md bg-white/5 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-slate-100 ring-1 ring-white/10 focus:outline-none focus:ring-violet-400/60"
            />
          </label>
        </div>
        <div className="flex gap-2 border-t border-white/10 px-5 py-3">
          <button onClick={copy} className="rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/15">
            {copied ? "✓ Copied" : "Copy email"}
          </button>
          <a
            href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"
          >
            Open in email app
          </a>
        </div>
      </div>
    </div>
  );
}
