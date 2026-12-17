"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisMode, AnalysisResult, HindsightOp, Invoice, MentalModel, Verdict } from "@/lib/types";
import { CONTRACTS, invoicesUpToMonth, SIM_DATES } from "@/lib/dataset";
import { api, type Health, type MemoryResponse } from "@/lib/api-client";
import { inr, MONTH_LABELS } from "@/lib/format";
import { InvoiceInbox, type Decision } from "./InvoiceInbox";
import { AnalysisPane, type FeedbackAction } from "./AnalysisPane";
import { MemoryInspector, type ActivityEntry } from "./MemoryInspector";
import { SimulatorBar, type SeedProgress } from "./SimulatorBar";
import { DemoGuide } from "./DemoGuide";
import { cx, Spinner } from "./ui";

const VENDORS = CONTRACTS.map(({ vendorId, vendorName }) => ({ vendorId, vendorName }));
const LS = { month: "dg.simMonth", decisions: "dg.decisions", uploads: "dg.uploads", mode: "dg.mode" };
const key = (id: string, m: AnalysisMode) => `${id}|${m}`;

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "info" | "err" | "memory";
  action?: { label: string; run: () => void };
}

function load<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function Dashboard() {
  const [hydrated, setHydrated] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [simMonth, setSimMonth] = useState(0);
  const [progress, setProgress] = useState<SeedProgress | null>(null);
  const [uploads, setUploads] = useState<Invoice[]>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<AnalysisMode>("stateless");
  const [compare, setCompare] = useState(false);
  const [forceFallback, setForceFallback] = useState(false);
  const [results, setResults] = useState<Record<string, AnalysisResult>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deciding, setDeciding] = useState<FeedbackAction | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Memory Inspector
  const [inspectVendor, setInspectVendor] = useState(VENDORS[0].vendorId);
  const [memEpoch, setMemEpoch] = useState<Record<string, number>>({});
  const [memData, setMemData] = useState<MemoryResponse | null>(null);
  const [memLoading, setMemLoading] = useState(false);
  const [models, setModels] = useState<Record<string, MentalModel | null>>({});
  const [mmLoading, setMmLoading] = useState<Record<string, boolean>>({});
  const [flash, setFlash] = useState(0);
  const inflight = useRef(new Set<string>());

  // ---- hydrate from localStorage
  useEffect(() => {
    setSimMonth(load(LS.month, 0));
    setDecisions(load(LS.decisions, {}));
    setUploads(load(LS.uploads, []));
    setMode(load<AnalysisMode>(LS.mode, "stateless"));
    setHydrated(true);
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(LS.month, JSON.stringify(simMonth));
    localStorage.setItem(LS.decisions, JSON.stringify(decisions));
    localStorage.setItem(LS.uploads, JSON.stringify(uploads));
    localStorage.setItem(LS.mode, JSON.stringify(mode));
  }, [hydrated, simMonth, decisions, uploads, mode]);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 12000 : 6000);
  }, []);

  const logOps = useCallback((ops: HindsightOp[] | undefined, source: string) => {
    if (!ops?.length) return;
    const at = Date.now();
    setActivity((a) => [...ops.map((o) => ({ ...o, at, source })).reverse(), ...a].slice(0, 200));
  }, []);

  const invoices = useMemo(() => [...invoicesUpToMonth(simMonth), ...uploads], [simMonth, uploads]);
  const selected = invoices.find((i) => i.id === selectedId) ?? null;

  // ---- memory changed for a vendor (or all): drop stale Hindsight results, refresh inspector
  const memoryChanged = useCallback((vendorIds: string[] | "all", keepInvoiceId?: string) => {
    const ids = vendorIds === "all" ? VENDORS.map((v) => v.vendorId) : vendorIds;
    setMemEpoch((e) => {
      const n = { ...e };
      for (const id of ids) n[id] = (n[id] ?? 0) + 1;
      return n;
    });
    setResults((r) => {
      const n: Record<string, AnalysisResult> = {};
      for (const [k, v] of Object.entries(r)) {
        // Stateless results never depend on memory; Hindsight results for untouched vendors stay valid.
        if (v.mode === "stateless" || v.invoiceId === keepInvoiceId) n[k] = v;
        else if (vendorIds !== "all") {
          const inv = [...invoicesUpToMonth(6), ...uploads].find((i) => i.id === v.invoiceId);
          if (inv && !ids.includes(inv.vendorId)) n[k] = v;
        }
      }
      return n;
    });
    setModels((m) => {
      const n = { ...m };
      for (const id of ids) delete n[id];
      return n;
    });
  }, [uploads]);

  // ---- analysis
  const runAnalysis = useCallback(
    async (inv: Invoice, m: AnalysisMode) => {
      const k = key(inv.id, m);
      if (inflight.current.has(k)) return;
      inflight.current.add(k);
      setLoading((l) => ({ ...l, [k]: true }));
      setErrors((e) => ({ ...e, [k]: "" }));
      try {
        const r = await api.analyze(inv, m, forceFallback);
        setResults((x) => ({ ...x, [k]: r }));
        logOps(r.ops, `analyze ${inv.invoiceNo}`);
        if (r.llm.fallbackReason && r.llm.provider !== "none") toast(`LLM fallback → ${r.llm.provider} ${r.llm.model}`, "info");
      } catch (e) {
        setErrors((x) => ({ ...x, [k]: e instanceof Error ? e.message : String(e) }));
      } finally {
        inflight.current.delete(k);
        setLoading((l) => ({ ...l, [k]: false }));
      }
    },
    [forceFallback, logOps, toast],
  );

  // Auto-run the visible analyses.
  useEffect(() => {
    if (!selected || progress) return;
    const modes: AnalysisMode[] = compare ? ["stateless", "hindsight"] : [mode];
    for (const m of modes) {
      const k = key(selected.id, m);
      if (!results[k] && !loading[k] && !errors[k]) void runAnalysis(selected, m);
    }
  }, [selected, mode, compare, results, loading, errors, runAnalysis, progress]);

  // ---- Memory Inspector feed
  useEffect(() => {
    if (selected) setInspectVendor(selected.vendorId);
  }, [selected?.vendorId]); // eslint-disable-line react-hooks/exhaustive-deps

  const inspectName = VENDORS.find((v) => v.vendorId === inspectVendor)?.vendorName ?? selected?.vendorName ?? inspectVendor;
  const epoch = memEpoch[inspectVendor] ?? 0;

  const loadModel = useCallback(
    async (vendorId: string, vendorName: string, force = false) => {
      setMmLoading((l) => ({ ...l, [vendorId]: true }));
      try {
        const r = await api.memory(vendorId, vendorName, "only", force);
        setModels((m) => ({ ...m, [vendorId]: r.mentalModel ?? null }));
        logOps(r.ops, `mental model ${vendorName}`);
      } catch (e) {
        setModels((m) => ({ ...m, [vendorId]: null }));
        logOps((e as { ops?: HindsightOp[] }).ops, "reflect");
      } finally {
        setMmLoading((l) => ({ ...l, [vendorId]: false }));
      }
    },
    [logOps],
  );

  useEffect(() => {
    if (!hydrated || progress) return;
    let cancelled = false;
    setMemLoading(true);
    api
      .memory(inspectVendor, inspectName, "none")
      .then((r) => {
        if (cancelled) return;
        setMemData(r);
        logOps(r.ops, `inspector ${inspectName}`);
        if ((r.total ?? 0) > 0 && models[inspectVendor] === undefined && !mmLoading[inspectVendor]) void loadModel(inspectVendor, inspectName);
      })
      .catch((e) => {
        if (cancelled) return;
        logOps((e as { ops?: HindsightOp[] }).ops, "inspector");
        setMemData({ bank: health?.bank ?? "", vendorId: inspectVendor, ops: [], contract: [], exceptions: [], invoices: [], observations: [], total: 0 });
      })
      .finally(() => !cancelled && setMemLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, inspectVendor, epoch, progress]);

  // ---- simulator
  const seedRange = useCallback(
    async (from: number, to: number, reset: boolean) => {
      try {
        if (reset) {
          setProgress({ month: from, target: to, message: "deleteBank() + createBank(): fresh memory…" });
          const r = await api.seed({ reset: true });
          logOps(r.ops, "simulator reset");
          setSimMonth(0);
          setDecisions({});
        }
        for (let m = from; m <= to; m++) {
          setProgress({ month: m, target: to, message: `retain(): ${MONTH_LABELS[m]} invoices${m === 1 ? " + signed contracts" : ""}…` });
          const r = await api.seed({ month: m });
          logOps(r.ops, `simulator month ${m}`);
          setSimMonth(m);
        }
        toast(`Memory now holds ${MONTH_LABELS[1]} → ${MONTH_LABELS[to]} for 3 vendors`, "memory");
      } catch (e) {
        logOps((e as { ops?: HindsightOp[] }).ops, "simulator");
        toast(e instanceof Error ? e.message : String(e), "err");
      } finally {
        setProgress(null);
        memoryChanged("all");
        // Warm reflect() mental models in the background so analyses can use them.
        setTimeout(() => {
          for (const v of VENDORS) void loadModel(v.vendorId, v.vendorName, true);
        }, 300);
      }
    },
    [logOps, toast, memoryChanged, loadModel],
  );

  const simulateAll = () => {
    if (simMonth > 0 && !window.confirm("Replay all 6 months? This resets the Hindsight bank (including learned exceptions) and re-retains the history.")) return;
    void seedRange(1, 6, true);
  };
  const travel = (m: number) => {
    if (m > simMonth) return void seedRange(simMonth + 1, m, simMonth === 0);
    if (!window.confirm(`Time-travel back to ${MONTH_LABELS[m]}? Memory is reset and replayed up to Month ${m}.`)) return;
    void seedRange(1, m, true);
  };
  const resetAll = async () => {
    if (!window.confirm("Wipe the Hindsight memory bank and start from an empty agent?")) return;
    setProgress({ month: 0, target: 0, message: "Resetting memory…" });
    try {
      const r = await api.seed({ reset: true });
      logOps(r.ops, "reset");
      setSimMonth(0);
      setDecisions({});
      setUploads([]);
      setSelectedId(null);
      toast("Memory wiped. DriftGuard now knows nothing — like a stateless tool.", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setProgress(null);
      memoryChanged("all");
    }
  };

  // ---- human-in-the-loop decisions
  const decide = async (action: FeedbackAction, note?: string) => {
    if (!selected) return;
    setDeciding(action);
    try {
      const asOf = SIM_DATES[simMonth] || new Date().toISOString().slice(0, 10);
      const r = await api.feedback(selected, action, note, asOf, forceFallback);
      logOps(r.ops, `${action} ${selected.invoiceNo}`);
      setDecisions((d) => ({
        ...d,
        [selected.id]: { status: action === "hold" ? "held" : action === "approve_remember" ? "remembered" : "approved", at: asOf, note },
      }));
      // Keep this invoice's verdict on screen; other invoices of the vendor re-run against the new memory.
      memoryChanged([selected.vendorId], selected.id);
      if (action === "approve_remember" && r.exception) {
        setInspectVendor(selected.vendorId);
        setFlash((f) => f + 1);
        const trap = invoices.find((i) => i.vendorId === selected.vendorId && i.scenario?.role === "trap" && i.id !== selected.id && !decisions[i.id]);
        toast(
          `◆ retain(): learned “accept ${r.exception.appliesTo} up to +${r.exception.maxVariancePct}%${r.exception.validUntil ? ` until ${r.exception.validUntil}` : ""}”`,
          "memory",
          trap ? { label: `Re-run ${trap.invoiceNo} →`, run: () => setSelectedId(trap.id) } : undefined,
        );
      } else {
        toast(action === "hold" ? "Payment held · invoice retained as disputed" : "Approved · invoice retained to memory", "ok");
      }
    } catch (e) {
      logOps((e as { ops?: HindsightOp[] }).ops, "feedback");
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setDeciding(null);
    }
  };

  // ---- PDF upload
  const upload = async (file: File) => {
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return toast("Please drop a PDF invoice", "err");
    if (file.size > 4 * 1024 * 1024) return toast("PDF is larger than 4 MB — please upload a smaller invoice", "err");
    setUploading(`Parsing ${file.name}…`);
    try {
      const r = await api.upload(file, forceFallback);
      setUploads((u) => [...u.filter((x) => x.invoiceNo !== r.invoice.invoiceNo), r.invoice]);
      setSelectedId(r.invoice.id);
      toast(
        `Parsed ${r.invoice.invoiceNo} (${inr(r.invoice.total)}) via ${r.llm.provider} · ${r.llm.model}${r.knownVendor ? "" : " · new vendor"}`,
        "ok",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setUploading(null);
    }
  };

  const verdicts: Record<string, Verdict | undefined> = {};
  for (const inv of invoices) verdicts[inv.id] = (results[key(inv.id, "hindsight")] ?? results[key(inv.id, "stateless")])?.verdict;

  const slot = (m: AnalysisMode) => (selected ? key(selected.id, m) : "");
  const paneResults = selected ? { stateless: results[slot("stateless")], hindsight: results[slot("hindsight")] } : {};
  const paneLoading = selected ? { stateless: loading[slot("stateless")], hindsight: loading[slot("hindsight")] } : {};
  const paneErrors = selected ? { stateless: errors[slot("stateless")] || undefined, hindsight: errors[slot("hindsight")] || undefined } : {};

  const inspectorVendors = useMemo(() => {
    const extra = selected && !VENDORS.some((v) => v.vendorId === selected.vendorId) ? [{ vendorId: selected.vendorId, vendorName: selected.vendorName }] : [];
    return [...VENDORS, ...extra];
  }, [selected]);

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-white/[0.07] bg-[#0c1019] px-5 py-3">
        <button onClick={() => setSelectedId(null)} className="flex items-center gap-2.5 text-left" title="Show the demo guide">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-lg font-black text-white shadow-lg shadow-violet-900/50">
            D
          </div>
          <div>
            <div className="text-[15px] font-bold leading-tight text-white">DriftGuard</div>
            <div className="text-[10.5px] leading-tight text-slate-400">AP agent that remembers every vendor</div>
          </div>
        </button>
        <SimulatorBar simMonth={simMonth} progress={progress} onSimulateAll={simulateAll} onTravel={travel} />
        <div className="ml-auto flex items-center gap-3 text-[10.5px]">
          <StatusDot ok={health?.hindsight.ok} label={`Hindsight ${health?.hindsight.version ?? ""}`} />
          <StatusDot ok={health?.llm.groq} label="Groq" />
          <StatusDot ok={health?.llm.gemini} label="Gemini" />
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-400" title="Skip Groq on every LLM call to demonstrate the automatic Gemini fallback">
            <input type="checkbox" checked={forceFallback} onChange={(e) => setForceFallback(e.target.checked)} className="accent-amber-400" />
            Simulate Groq outage
          </label>
          <button onClick={resetAll} disabled={!!progress} className="rounded-md px-2 py-1 text-slate-400 ring-1 ring-white/10 hover:bg-white/5 hover:text-white disabled:opacity-40">
            Reset memory
          </button>
        </div>
      </header>

      {/* 3 panes */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[264px_minmax(0,1fr)_330px] lg:overflow-hidden xl:grid-cols-[300px_minmax(0,1fr)_370px]">
        <aside className="max-h-[45vh] shrink-0 overflow-hidden border-b border-white/[0.07] bg-[#0b0f17] lg:max-h-none lg:min-h-0 lg:border-b-0 lg:border-r">
          <InvoiceInbox
            invoices={invoices}
            selectedId={selectedId}
            verdicts={verdicts}
            decisions={decisions}
            simMonth={simMonth}
            uploading={uploading}
            onSelect={setSelectedId}
            onUpload={upload}
          />
        </aside>
        <section className="shrink-0 lg:min-h-0 lg:overflow-y-auto">
          {!hydrated ? (
            <div className="flex h-full items-center justify-center text-slate-500">
              <Spinner />
            </div>
          ) : selected ? (
            <AnalysisPane
              invoice={selected}
              mode={mode}
              compare={compare}
              results={paneResults}
              loading={paneLoading}
              errors={paneErrors}
              decision={decisions[selected.id]}
              deciding={deciding}
              simMonth={simMonth}
              onMode={setMode}
              onCompare={setCompare}
              onRun={(m) => {
                setErrors((x) => ({ ...x, [key(selected.id, m)]: "" }));
                void runAnalysis(selected, m);
              }}
              onDecide={decide}
            />
          ) : (
            <DemoGuide
              simMonth={simMonth}
              busy={!!progress}
              decisions={decisions}
              onSimulate={simulateAll}
              onOpen={(id, m) => {
                setSelectedId(id);
                if (m) {
                  setCompare(false);
                  setMode(m);
                }
              }}
            />
          )}
        </section>
        <aside className="h-[70vh] shrink-0 border-t border-white/[0.07] bg-[#0b0f17] lg:h-auto lg:min-h-0 lg:border-l lg:border-t-0">
          <MemoryInspector
            vendors={inspectorVendors}
            vendorId={inspectVendor}
            onVendor={setInspectVendor}
            data={memData?.vendorId === inspectVendor ? memData : null}
            loading={memLoading}
            mentalModel={models[inspectVendor]}
            mmLoading={!!mmLoading[inspectVendor]}
            onRefreshModel={() => void loadModel(inspectVendor, inspectName, true)}
            activity={activity}
            flash={flash}
            bank={health?.bank ?? "driftguard-ap-bank"}
          />
        </aside>
      </main>

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "fade-up pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-2xl ring-1",
              t.tone === "err" && "bg-rose-950 text-rose-100 ring-rose-500/40",
              t.tone === "ok" && "bg-emerald-950 text-emerald-100 ring-emerald-500/40",
              t.tone === "memory" && "bg-violet-950 text-violet-100 ring-violet-400/50",
              t.tone === "info" && "bg-slate-900 text-slate-100 ring-white/15",
            )}
          >
            <span>{t.text}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
                className="shrink-0 rounded-md bg-white/15 px-2.5 py-1 text-xs font-semibold hover:bg-white/25"
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusDot({ ok, label }: { ok: boolean | undefined; label: string }) {
  return (
    <span className="flex items-center gap-1 text-slate-400">
      <span className={cx("h-1.5 w-1.5 rounded-full", ok === undefined ? "bg-slate-600" : ok ? "bg-emerald-400" : "bg-rose-500")} />
      {label}
    </span>
  );
}
