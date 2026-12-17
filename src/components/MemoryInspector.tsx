"use client";

import { useEffect, useState } from "react";
import type { HindsightOp, MemoryFact, MentalModel } from "@/lib/types";
import type { MemoryResponse } from "@/lib/api-client";
import { fmtDate } from "@/lib/format";
import { Chip, cx, Spinner } from "./ui";

export interface ActivityEntry extends HindsightOp {
  at: number;
  source: string;
}

type Tab = "contract" | "exceptions" | "model" | "history" | "activity";

export function MemoryInspector({
  vendors,
  vendorId,
  onVendor,
  data,
  loading,
  mentalModel,
  mmLoading,
  onRefreshModel,
  activity,
  flash,
  bank,
}: {
  vendors: Array<{ vendorId: string; vendorName: string }>;
  vendorId: string;
  onVendor: (id: string) => void;
  data: MemoryResponse | null;
  loading: boolean;
  mentalModel: MentalModel | null | undefined;
  mmLoading: boolean;
  onRefreshModel: () => void;
  activity: ActivityEntry[];
  flash: number;
  bank: string;
}) {
  const [tab, setTab] = useState<Tab>("contract");
  // Jump to the exceptions tab when a new exception is learned.
  useEffect(() => {
    if (flash) setTab("exceptions");
  }, [flash]);

  const counts = {
    contract: data?.contract?.length ?? 0,
    exceptions: data?.exceptions?.length ?? 0,
    history: (data?.invoices?.length ?? 0) + (data?.observations?.length ?? 0),
  };
  const tabs: Array<[Tab, string]> = [
    ["contract", `Contract facts${counts.contract ? ` ${counts.contract}` : ""}`],
    ["exceptions", `Learned exceptions${counts.exceptions ? ` ${counts.exceptions}` : ""}`],
    ["model", "Mental model"],
    ["history", `History${counts.history ? ` ${counts.history}` : ""}`],
    ["activity", `Activity${activity.length ? ` ${activity.length}` : ""}`],
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-white/[0.06] px-4 pb-3 pt-4">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">◆ Memory Inspector</div>
          <div className="font-mono text-[10px] text-slate-500" title="Hindsight memory bank">
            {bank} · {data?.total ?? 0} memories
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {vendors.map((v) => (
            <button
              key={v.vendorId}
              onClick={() => onVendor(v.vendorId)}
              className={cx(
                "rounded-md px-2 py-1 text-[11px] transition",
                v.vendorId === vendorId ? "bg-violet-500/20 text-violet-100 ring-1 ring-violet-400/40" : "text-slate-400 hover:bg-white/5 hover:text-slate-200",
              )}
            >
              {v.vendorName.replace(/ (Pvt Ltd|Systems|& Logistics)$/, "")}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-1 border-b border-white/[0.06] px-2" role="tablist">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cx(
              "border-b-2 px-2 py-2 text-[11px] transition",
              tab === k ? "border-violet-400 text-white" : "border-transparent text-slate-400 hover:text-slate-200",
              k === "exceptions" && flash > 0 && "text-violet-200",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {loading && !data && (
          <div className="flex items-center gap-2 p-3 text-xs text-slate-400">
            <Spinner /> listMemories()…
          </div>
        )}
        {tab === "contract" && <FactList facts={data?.contract} empty="No contract in memory yet — run the simulator (Month 1 retains signed contracts)." />}
        {tab === "exceptions" && (
          <div key={flash} className={cx(flash > 0 && "pulse-in rounded-lg")}>
            <FactList
              facts={data?.exceptions}
              tone="violet"
              empty="No learned exceptions yet. Flag an invoice YELLOW, write a one-line note and click “Approve & Remember” — it is stored here via retain()."
            />
          </div>
        )}
        {tab === "model" && <ModelView model={mentalModel} loading={mmLoading} onRefresh={onRefreshModel} />}
        {tab === "history" && (
          <>
            {(data?.observations?.length ?? 0) > 0 && (
              <>
                <SectionLabel>Observations (auto-consolidated by Hindsight)</SectionLabel>
                <FactList facts={data?.observations} tone="sky" />
              </>
            )}
            <SectionLabel>Invoice facts</SectionLabel>
            <FactList facts={data?.invoices} empty="No invoices retained yet." />
          </>
        )}
        {tab === "activity" && <ActivityLog entries={activity} />}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 mt-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{children}</div>;
}

function FactList({ facts, empty, tone }: { facts?: MemoryFact[]; empty?: string; tone?: "violet" | "sky" }) {
  if (!facts) return null;
  if (facts.length === 0) return <div className="rounded-lg bg-white/[0.03] p-3 text-xs leading-relaxed text-slate-400">{empty}</div>;
  return (
    <ul className="space-y-1.5">
      {facts.map((f) => (
        <li
          key={f.id}
          className={cx(
            "fade-up rounded-lg px-2.5 py-2 text-[11.5px] leading-snug ring-1",
            tone === "violet" ? "bg-violet-500/10 text-violet-50 ring-violet-400/25" : tone === "sky" ? "bg-sky-500/[0.07] text-slate-200 ring-sky-400/15" : "bg-white/[0.03] text-slate-200 ring-white/[0.05]",
          )}
        >
          {f.text.split(" | ")[0]}
          <div className="mt-1 flex gap-1.5 text-[9.5px] text-slate-500">
            {f.type && <span>{f.type}</span>}
            {f.date && <span>· {fmtDate(f.date.slice(0, 10))}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ModelView({ model, loading, onRefresh }: { model: MentalModel | null | undefined; loading: boolean; onRefresh: () => void }) {
  if (loading && !model) {
    return (
      <div className="space-y-2 p-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <Spinner /> reflect() is synthesising a vendor mental model from memory…
        </div>
        <div className="text-[10.5px] text-slate-500">Hindsight reasons over contract facts, invoices, observations and exceptions (≈10 s).</div>
      </div>
    );
  }
  if (!model) {
    return (
      <button onClick={onRefresh} className="m-2 rounded-md bg-violet-500/15 px-3 py-2 text-xs text-violet-100 hover:bg-violet-500/25">
        Run reflect()
      </button>
    );
  }
  const tone = model.riskLevel === "high" ? "rose" : model.riskLevel === "medium" ? "amber" : "emerald";
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-lg bg-white/[0.03] p-3">
        <div className="relative h-14 w-14 shrink-0">
          <svg viewBox="0 0 36 36" className="h-14 w-14 -rotate-90">
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r="15.5"
              fill="none"
              stroke={tone === "rose" ? "#fb7185" : tone === "amber" ? "#fbbf24" : "#34d399"}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(model.reliabilityScore / 100) * 97.4} 97.4`}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white">{model.reliabilityScore}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Billing reliability</div>
          <Chip tone={tone}>{model.riskLevel.toUpperCase()} RISK</Chip>
        </div>
        <button onClick={onRefresh} disabled={loading} className="ml-auto text-[10px] text-violet-300 hover:text-violet-200 disabled:opacity-50">
          {loading ? "refreshing…" : "↻ reflect()"}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-slate-300">{model.summary}</p>
      <ModelList title="Recurring billing quirks" items={model.recurringQuirks} />
      <ModelList title="Active learned exceptions" items={model.activeExceptions} violet />
      <ModelList title="Contract terms to enforce" items={model.contractHighlights} />
      <div className="text-[9.5px] text-slate-500">Synthesised by Hindsight reflect() · {new Date(model.generatedAt).toLocaleTimeString()}</div>
    </div>
  );
}

function ModelList({ title, items, violet }: { title: string; items: string[]; violet?: boolean }) {
  if (!items.length) return null;
  return (
    <div>
      <SectionLabel>{title}</SectionLabel>
      <ul className="space-y-1">
        {items.map((t, i) => (
          <li key={i} className={cx("rounded-md px-2 py-1.5 text-[11.5px] leading-snug", violet ? "bg-violet-500/10 text-violet-100" : "bg-white/[0.03] text-slate-300")}>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

const OP_COLOR: Record<HindsightOp["op"], string> = {
  retain: "text-emerald-300",
  recall: "text-violet-300",
  reflect: "text-fuchsia-300",
  listMemories: "text-sky-300",
  createBank: "text-slate-300",
  deleteBank: "text-rose-300",
};

function ActivityLog({ entries }: { entries: ActivityEntry[] }) {
  if (!entries.length) return <div className="p-3 text-xs text-slate-500">Every Hindsight API call DriftGuard makes appears here, live.</div>;
  return (
    <ul className="space-y-1 font-mono text-[10.5px]">
      {entries.map((e, i) => (
        <li key={i} className="fade-up flex gap-2 rounded px-1.5 py-1 hover:bg-white/[0.03]">
          <span className="shrink-0 text-slate-600">{new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
          <span className={cx("w-[74px] shrink-0 font-semibold", e.ok ? OP_COLOR[e.op] : "text-rose-400")}>
            {e.op}()
          </span>
          <span className="min-w-0 flex-1 truncate text-slate-400" title={e.detail}>
            {e.detail}
          </span>
          <span className="shrink-0 tabular-nums text-slate-500">{(e.ms / 1000).toFixed(1)}s</span>
        </li>
      ))}
    </ul>
  );
}
