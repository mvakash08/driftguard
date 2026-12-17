"use client";

import { useRef, useState } from "react";
import type { Invoice, Verdict } from "@/lib/types";
import { fmtDate, inr, MONTH_LABELS } from "@/lib/format";
import { Chip, cx, Spinner, VerdictBadge } from "./ui";

export interface Decision {
  status: "approved" | "remembered" | "held";
  at: string;
  note?: string;
}

const SAMPLES = [
  { file: "apex-freight-APX-26-27-1220.pdf", label: "Apex Freight · 6.5% surcharge" },
  { file: "deccan-compute-DCS-INV-2612-219.pdf", label: "Deccan Compute · GPU +15%" },
  { file: "golconda-office-supplies-GOS-1187.pdf", label: "New vendor · IGST error" },
];

type Filter = "triage" | "all" | "done";

export function InvoiceInbox({
  invoices,
  selectedId,
  verdicts,
  decisions,
  simMonth,
  uploading,
  onSelect,
  onUpload,
}: {
  invoices: Invoice[];
  selectedId: string | null;
  verdicts: Record<string, Verdict | undefined>;
  decisions: Record<string, Decision | undefined>;
  simMonth: number;
  uploading: string | null;
  onSelect: (id: string) => void;
  onUpload: (file: File) => void;
}) {
  const [filter, setFilter] = useState<Filter>("triage");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const needsTriage = (i: Invoice) => !decisions[i.id] && (i.scenario?.role !== "history" || i.source === "upload");
  const shown = invoices
    .filter((i) => (filter === "all" ? true : filter === "triage" ? needsTriage(i) : !needsTriage(i)))
    .sort((a, b) => (b.month === 0 ? 99 : b.month) - (a.month === 0 ? 99 : a.month) || b.date.localeCompare(a.date));
  const triageCount = invoices.filter(needsTriage).length;

  const handleFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (f) onUpload(f);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Upload */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !uploading && fileRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
        className={cx(
          "m-3 cursor-pointer rounded-xl border border-dashed p-3 text-center transition",
          drag ? "border-violet-400 bg-violet-500/10" : "border-white/15 hover:border-violet-400/60 hover:bg-white/[0.03]",
        )}
      >
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => (handleFiles(e.target.files), (e.target.value = ""))} />
        {uploading ? (
          <div className="flex items-center justify-center gap-2 text-sm text-violet-200">
            <Spinner /> {uploading}
          </div>
        ) : (
          <>
            <div className="text-sm font-medium text-slate-200">⇪ Drop a PDF invoice</div>
            <div className="text-[11px] text-slate-500">Parsed server-side → Groq/Gemini → analysed live</div>
          </>
        )}
      </div>
      <div className="mx-3 -mt-1 mb-2 flex flex-wrap gap-1">
        {SAMPLES.map((s) => (
          <a
            key={s.file}
            href={`/samples/${s.file}`}
            download
            className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-white/10 hover:text-slate-200"
            title="Download this sample PDF, then drop it above"
          >
            ↓ {s.label}
          </a>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-1 border-y border-white/[0.06] px-3 py-2">
        {(
          [
            ["triage", `Needs triage (${triageCount})`],
            ["all", `All (${invoices.length})`],
            ["done", "Processed"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={cx("rounded-md px-2 py-1 text-xs", filter === k ? "bg-white/10 text-white" : "text-slate-400 hover:text-slate-200")}
          >
            {label}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {simMonth === 0 && invoices.length === 0 && (
          <div className="m-3 rounded-lg bg-violet-500/10 p-3 text-xs leading-relaxed text-violet-100">
            Memory is empty. Click <b>Simulate 6 Months of Invoices</b> to retain contracts and Jul→Dec 2026 invoices into Hindsight, or upload a PDF.
          </div>
        )}
        {shown.length === 0 && invoices.length > 0 && <div className="p-4 text-center text-xs text-slate-500">Nothing here.</div>}
        {shown.map((inv) => {
          const d = decisions[inv.id];
          const v = verdicts[inv.id];
          return (
            <button
              key={inv.id}
              onClick={() => onSelect(inv.id)}
              className={cx(
                "fade-up mb-1 w-full rounded-lg px-3 py-2.5 text-left transition",
                selectedId === inv.id ? "bg-violet-500/15 ring-1 ring-violet-400/40" : "hover:bg-white/[0.04]",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-slate-100">{inv.vendorName}</div>
                  <div className="truncate font-mono text-[10.5px] text-slate-500">{inv.invoiceNo}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[13px] font-semibold tabular-nums text-slate-100">{inr(inv.total)}</div>
                  <div className="text-[10px] text-slate-500">{fmtDate(inv.date)}</div>
                </div>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                {v && <VerdictBadge verdict={v} />}
                {inv.source === "upload" && <Chip tone="sky">PDF upload</Chip>}
                {inv.scenario?.label && <Chip tone={inv.scenario.role === "trap" ? "rose" : "amber"}>{inv.scenario.label}</Chip>}
                {inv.month > 0 && !inv.scenario?.label && <Chip>{MONTH_LABELS[inv.month]}</Chip>}
                {d ? (
                  <Chip tone={d.status === "held" ? "rose" : d.status === "remembered" ? "violet" : "emerald"}>
                    {d.status === "held" ? "Held · disputed" : d.status === "remembered" ? "◆ Approved & remembered" : "Approved"}
                  </Chip>
                ) : inv.scenario?.historyStatus === "paid" ? (
                  <Chip tone="slate">Paid · in memory</Chip>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
