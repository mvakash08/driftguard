// Hindsight Cloud wrapper: the only module that talks to the memory layer.
// Every call is timed and pushed onto an `ops` array so the UI can show
// exactly which retain / recall / reflect calls powered a decision.

import "server-only";
import { HindsightClient } from "@vectorize-io/hindsight-client";
import type { Contract, HindsightOp, Invoice, LearnedException, MemoryFact, MentalModel } from "./types";
import { contractToMemoryText, CONTRACTS, INVOICES, SEEDED_APPROVALS } from "./dataset";
import { rs } from "./format";

export const BANK_ID = process.env.HINDSIGHT_BANK_ID || "driftguard-ap-bank";
const BASE_URL = process.env.HINDSIGHT_BASE_URL || "https://api.hindsight.vectorize.io";

let _client: HindsightClient | null = null;
export function hindsightConfigured(): boolean {
  return Boolean(process.env.HINDSIGHT_API_KEY);
}
function client(): HindsightClient {
  if (!process.env.HINDSIGHT_API_KEY) throw new Error("HINDSIGHT_API_KEY is not configured");
  if (!_client) {
    _client = new HindsightClient({
      baseUrl: BASE_URL,
      apiKey: process.env.HINDSIGHT_API_KEY,
      userAgent: "driftguard/1.0",
      maxAttempts: 3,
    });
  }
  return _client;
}

async function track<T>(ops: HindsightOp[], op: HindsightOp["op"], detail: string, fn: () => Promise<T>): Promise<T> {
  const t = Date.now();
  try {
    const r = await fn();
    ops.push({ op, ms: Date.now() - t, detail, ok: true });
    return r;
  } catch (e) {
    ops.push({ op, ms: Date.now() - t, detail: `${detail} — ${errMsg(e)}`, ok: false });
    throw e;
  }
}

/** Per-operation time budgets: a stalled memory call must never freeze the demo. */
const TIMEOUT_MS = { recall: 12000, retain: 30000, reflect: 45000, list: 15000, bank: 20000 } as const;
const t = (k: keyof typeof TIMEOUT_MS) => AbortSignal.timeout(TIMEOUT_MS[k]);

export function errMsg(e: unknown): string {
  if (e instanceof Error && e.name === "TimeoutError") return "timed out";
  if (e instanceof Error) return e.message.slice(0, 300);
  return String(e).slice(0, 300);
}

// ---------------------------------------------------------------------------
// Bank lifecycle

const BANK_CONFIG = {
  name: "DriftGuard AP Memory",
  reflectMission:
    "You are DriftGuard, a skeptical senior Accounts Payable controller for Nizam Fresh Retail (Hyderabad). " +
    "You protect the company from vendor overbilling: silent surcharge creep, rate-card violations, duplicate billing and GST errors. " +
    "Always ground answers in contract terms, past invoices (with invoice numbers and dates) and finance-approved exceptions. Amounts are in INR.",
  retainMission:
    "Extract vendor contract terms (rates, caps, payment terms, GST), every invoice's number, date, line items, unit rates, surcharge percentages and amounts, " +
    "invoice status (paid, on hold, disputed), and every finance-approved exception with its scope, allowed variance and validity. Ignore boilerplate.",
  observationsMission:
    "Track durable vendor billing patterns: surcharge or price trends over time, repeated or duplicate charges, contract violations, and which exceptions finance approved. " +
    "Highlight when a vendor's behaviour drifts away from its contract.",
  disposition: { skepticism: 4, literalism: 4, empathy: 2 },
};

let bankReady: Promise<void> | null = null;
export function ensureBank(ops: HindsightOp[]): Promise<void> {
  if (!bankReady) {
    bankReady = track(ops, "createBank", `configure bank ${BANK_ID}`, async () => {
      await client().createBank(BANK_ID, { ...BANK_CONFIG, signal: t("bank") });
    }).catch((e) => {
      bankReady = null;
      throw e;
    });
  }
  return bankReady;
}

export async function resetBank(ops: HindsightOp[]): Promise<void> {
  await track(ops, "deleteBank", `delete bank ${BANK_ID}`, async () => {
    try {
      await client().deleteBank(BANK_ID, { signal: t("bank") });
    } catch (e) {
      // A bank that does not exist yet is already "reset".
      if (!/404|not found/i.test(errMsg(e))) throw e;
    }
  });
  bankReady = null;
  mentalModelCache.clear();
  versions.clear();
  await ensureBank(ops);
}

// ---------------------------------------------------------------------------
// Memory documents

type MemoryKind = "contract" | "invoice" | "exception";

interface RetainItem {
  content: string;
  timestamp: string;
  context: string;
  document_id: string;
  tags: string[];
  metadata: Record<string, string>;
}

const tagsFor = (vendorId: string, kind: MemoryKind) => [`vendor:${vendorId}`, `kind:${kind}`];

export function contractItem(c: Contract): RetainItem {
  return {
    content: contractToMemoryText(c),
    timestamp: `${c.effectiveFrom}T09:00:00Z`,
    context: `signed vendor master contract ${c.contractRef}`,
    document_id: `contract-${c.vendorId}`,
    tags: tagsFor(c.vendorId, "contract"),
    metadata: { kind: "contract", vendor_id: c.vendorId, payload: JSON.stringify(c) },
  };
}

export type InvoiceStatus = "paid" | "on hold - awaiting finance decision" | "approved by finance" | "held and disputed";

export function invoiceToMemoryText(inv: Invoice, status: InvoiceStatus): string {
  const lines = inv.lineItems
    .map(
      (l) =>
        `- ${l.description} (HSN/SAC ${l.hsnSac}): qty ${l.quantity} x ${rs(l.unitRate)} = ${rs(l.amount)}` +
        (l.pct !== undefined ? ` [surcharge ${l.pct}% of base]` : "") +
        (l.poRate !== undefined ? ` [PO rate ${rs(l.poRate)}]` : ""),
    )
    .join("\n");
  return [
    `INVOICE ${inv.invoiceNo} from ${inv.vendorName} (GSTIN ${inv.vendorGstin}) dated ${inv.date}, PO ${inv.poReference ?? "n/a"}.`,
    lines,
    `Subtotal ${rs(inv.subtotal)}, CGST ${rs(inv.cgst)}, SGST ${rs(inv.sgst)}, IGST ${rs(inv.igst)}, total ${rs(inv.total)}.`,
    inv.notes ? `Vendor note: ${inv.notes}` : "",
    `Status: ${status}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function invoiceItem(inv: Invoice, status: InvoiceStatus, decidedOn?: string): RetainItem {
  return {
    content: invoiceToMemoryText(inv, status),
    timestamp: `${decidedOn ?? inv.date}T10:00:00Z`,
    context: `vendor invoice processed by accounts payable (${status})`,
    document_id: `invoice-${inv.vendorId}-${inv.invoiceNo}`,
    tags: tagsFor(inv.vendorId, "invoice"),
    metadata: {
      kind: "invoice",
      vendor_id: inv.vendorId,
      invoice_no: inv.invoiceNo,
      date: inv.date,
      status,
      payload: JSON.stringify({ ...inv, scenario: undefined }),
    },
  };
}

export function exceptionToMemoryText(ex: LearnedException, vendorName: string): string {
  return [
    `FINANCE-APPROVED EXCEPTION for ${vendorName} recorded on ${ex.approvedOn}${ex.sourceInvoiceNo ? ` while reviewing invoice ${ex.sourceInvoiceNo}` : ""}.`,
    `Finance manager note: "${ex.note}"`,
    `Rule learned: accept ${ex.appliesTo} billed up to ${ex.maxVariancePct}% above the contracted rate` +
      (ex.validUntil ? ` until ${ex.validUntil}.` : "."),
  ].join("\n");
}

export function exceptionItem(ex: LearnedException, vendorName: string): RetainItem {
  return {
    content: exceptionToMemoryText(ex, vendorName),
    timestamp: `${ex.approvedOn}T11:00:00Z`,
    context: "human-in-the-loop approval by finance manager (Approve & Remember)",
    document_id: `exception-${ex.vendorId}-${ex.sourceInvoiceNo ?? ex.approvedOn}-${ex.appliesTo}`.replace(/\s+/g, "_"),
    tags: tagsFor(ex.vendorId, "exception"),
    metadata: { kind: "exception", vendor_id: ex.vendorId, payload: JSON.stringify(ex) },
  };
}

async function retainItems(items: RetainItem[], ops: HindsightOp[], label: string): Promise<number> {
  if (items.length === 0) return 0;
  // Every item has a document_id, so a retry upserts instead of duplicating memories.
  const once = () => track(ops, "retain", `${label}: ${items.length} item(s)`, () => client().retainBatch(BANK_ID, items, { async: false, signal: t("retain") }));
  try {
    await once();
  } catch {
    await once();
  }
  for (const it of items) bumpVersion(it.metadata.vendor_id);
  return items.length;
}

/** Seed one simulator month: contracts (month 1), that month's invoices, and past human approvals. */
export async function seedMonth(month: number, ops: HindsightOp[]) {
  const items: RetainItem[] = [];
  if (month === 1) items.push(...CONTRACTS.map(contractItem));
  const invoices = INVOICES.filter((i) => i.month === month && i.scenario?.role !== "trap");
  for (const inv of invoices) {
    items.push(invoiceItem(inv, inv.scenario?.historyStatus === "pending-review" ? "on hold - awaiting finance decision" : "paid"));
  }
  const approvals = SEEDED_APPROVALS.filter((a) => a.month === month);
  for (const a of approvals) {
    const c = CONTRACTS.find((x) => x.vendorId === a.vendorId)!;
    items.push(
      exceptionItem(
        {
          vendorId: a.vendorId,
          appliesTo: a.appliesTo,
          keywords: a.keywords,
          maxVariancePct: a.maxVariancePct,
          note: a.note,
          approvedOn: a.date,
          sourceInvoiceNo: a.invoiceNo,
        },
        c.vendorName,
      ),
    );
  }
  await ensureBank(ops);
  const count = await retainItems(items, ops, `Month ${month} seed`);
  return {
    month,
    retained: count,
    contracts: month === 1 ? CONTRACTS.length : 0,
    invoices: invoices.map((i) => i.invoiceNo),
    approvals: approvals.length,
  };
}

export async function retainInvoiceDecision(inv: Invoice, status: InvoiceStatus, ops: HindsightOp[], decidedOn?: string) {
  return retainItems([invoiceItem(inv, status, decidedOn)], ops, `${status}: ${inv.invoiceNo}`);
}

export async function retainException(ex: LearnedException, vendorName: string, ops: HindsightOp[], approvedInvoice?: Invoice) {
  const items = [exceptionItem(ex, vendorName)];
  if (approvedInvoice) items.push(invoiceItem(approvedInvoice, "approved by finance", ex.approvedOn));
  return retainItems(items, ops, `learned exception for ${vendorName}`);
}

/** Just the vendor's contract, from memory (newest effective date wins). */
export async function recallContract(vendorId: string, ops: HindsightOp[]): Promise<Contract | undefined> {
  const r = await track(ops, "recall", "contract terms", () =>
    client().recall(BANK_ID, "contract rates caps surcharge limits payment terms GST", {
      tags: [`vendor:${vendorId}`, "kind:contract"],
      tagsMatch: "all_strict",
      budget: "low",
      maxTokens: 1500,
      signal: t("recall"),
    }),
  );
  const contracts: Contract[] = [];
  for (const x of r.results) {
    try {
      if (x.metadata?.kind === "contract" && x.metadata.payload) contracts.push(JSON.parse(x.metadata.payload) as Contract);
    } catch {
      /* ignore */
    }
  }
  return contracts.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}

/** A user-uploaded vendor contract becomes a world fact for that vendor. */
export async function retainContract(c: Contract, ops: HindsightOp[]) {
  return retainItems([contractItem(c)], ops, `contract ${c.contractRef}`);
}

// ---------------------------------------------------------------------------
// Recall

export interface RecalledDoc {
  kind: MemoryKind;
  documentId: string;
  payload: unknown;
  status?: string;
}

export interface VendorRecall {
  facts: MemoryFact[];
  docs: RecalledDoc[];
}

function toFact(r: { id: string; text: string; type?: string | null; mentioned_at?: string | null; occurred_start?: string | null; document_id?: string | null; tags?: string[] | null; metadata?: Record<string, string> | null }): MemoryFact {
  return {
    id: r.id,
    text: r.text,
    type: r.type,
    date: r.occurred_start ?? r.mentioned_at ?? null,
    documentId: r.document_id ?? null,
    tags: r.tags ?? [],
    kind: r.metadata?.kind ?? r.tags?.find((t) => t.startsWith("kind:"))?.slice(5),
  };
}

/**
 * Three focused recalls in parallel — general history, contract terms, approved
 * exceptions — all scoped to the vendor's tag. Structured payloads ride along in
 * each fact's metadata, so the rules engine works only from what memory returned.
 */
export async function recallVendor(vendorId: string, query: string, ops: HindsightOp[]): Promise<VendorRecall> {
  const vt = `vendor:${vendorId}`;
  const c = client();
  const run = (label: string, q: string, tags: string[], maxTokens: number) =>
    track(ops, "recall", label, () =>
      c.recall(BANK_ID, q, { tags, tagsMatch: tags.length > 1 ? "all_strict" : "any_strict", budget: "mid", maxTokens, signal: t("recall") }),
    ).then((r) => r.results);

  const [history, contract, exceptions] = await Promise.all([
    run("vendor billing history", query, [vt], 6000),
    run("contract terms", "contract rates caps surcharge limits payment terms GST", [vt, "kind:contract"], 1500),
    run("approved exceptions", "finance approved exception allowed variance note", [vt, "kind:exception"], 1500),
  ]);

  const all = [...contract, ...exceptions, ...history];
  const seenFact = new Set<string>();
  const facts: MemoryFact[] = [];
  const docs = new Map<string, RecalledDoc>();
  for (const r of all) {
    if (!seenFact.has(r.id)) {
      seenFact.add(r.id);
      facts.push(toFact(r));
    }
    const md = r.metadata;
    if (md?.payload && md.kind && r.document_id && !docs.has(r.document_id)) {
      try {
        docs.set(r.document_id, {
          kind: md.kind as MemoryKind,
          documentId: r.document_id,
          payload: JSON.parse(md.payload),
          status: md.status,
        });
      } catch {
        /* ignore malformed payloads */
      }
    }
  }
  return { facts, docs: [...docs.values()] };
}

// ---------------------------------------------------------------------------
// Memory Inspector listing

export async function listVendorMemories(vendorId: string, ops: HindsightOp[]) {
  const c = client();
  const list = (kind: MemoryKind | "all", limit: number) =>
    track(ops, "listMemories", `${kind} memories`, () =>
      c.listMemories(BANK_ID, {
        tags: kind === "all" ? [`vendor:${vendorId}`] : [`vendor:${vendorId}`, `kind:${kind}`],
        tagsMatch: "all_strict",
        limit,
        signal: t("list"),
      }),
    ).then((r) =>
      r.items.map(
        (m): MemoryFact => ({
          id: m.id,
          text: m.text ?? "",
          type: m.fact_type,
          date: m.occurred_start ?? m.mentioned_at ?? m.date ?? null,
          documentId: m.document_id ?? null,
          tags: m.tags ?? [],
          kind: kind === "all" ? m.tags?.find((t) => t.startsWith("kind:"))?.slice(5) : kind,
        }),
      ),
    );
  const [contract, exceptions, invoices, all] = await Promise.all([
    list("contract", 30),
    list("exception", 30),
    list("invoice", 100),
    list("all", 200),
  ]);
  const byDate = (a: MemoryFact, b: MemoryFact) => (b.date ?? "").localeCompare(a.date ?? "");
  const observations = all.filter((m) => m.type === "observation");
  return {
    contract,
    exceptions: exceptions.sort(byDate),
    invoices: invoices.sort(byDate),
    observations,
    total: all.length,
  };
}

// ---------------------------------------------------------------------------
// Reflect → vendor Mental Model (cached per vendor until new memories land)

// Shared via globalThis so every route handler (and dev hot-reloads) see the same cache.
type Shared = {
  versions: Map<string, number>;
  mentalModels: Map<string, { version: number; model: MentalModel }>;
  inflight: Map<string, Promise<MentalModel>>;
};
const shared: Shared = ((globalThis as unknown as { __driftguard?: Shared }).__driftguard ??= {
  versions: new Map(),
  mentalModels: new Map(),
  inflight: new Map(),
});
const versions = shared.versions;
function bumpVersion(vendorId: string) {
  versions.set(vendorId, (versions.get(vendorId) ?? 0) + 1);
}
const mentalModelCache = shared.mentalModels;

const MENTAL_MODEL_SCHEMA = {
  type: "object",
  properties: {
    reliabilityScore: { type: "integer", minimum: 0, maximum: 100, description: "0 = untrustworthy billing, 100 = always bills exactly per contract" },
    riskLevel: { type: "string", enum: ["low", "medium", "high"] },
    summary: { type: "string", description: "2-3 sentence profile of this vendor's billing behaviour" },
    recurringQuirks: { type: "array", items: { type: "string" }, description: "Recurring billing patterns or problems with invoice numbers / dates" },
    activeExceptions: { type: "array", items: { type: "string" }, description: "Finance-approved exceptions still in force" },
    contractHighlights: { type: "array", items: { type: "string" }, description: "Key contract terms to enforce" },
  },
  required: ["reliabilityScore", "riskLevel", "summary", "recurringQuirks", "activeExceptions", "contractHighlights"],
};

export function cachedMentalModel(vendorId: string): MentalModel | undefined {
  const hit = mentalModelCache.get(vendorId);
  if (hit && hit.version === (versions.get(vendorId) ?? 0)) return hit.model;
  return undefined;
}

const inflight = shared.inflight;

export function reflectVendor(vendorId: string, vendorName: string, ops: HindsightOp[], force = false): Promise<MentalModel> {
  const cached = !force ? cachedMentalModel(vendorId) : undefined;
  if (cached) return Promise.resolve(cached);
  const key = `${vendorId}:${versions.get(vendorId) ?? 0}`;
  const existing = inflight.get(key);
  if (existing) return existing;
  const version = versions.get(vendorId) ?? 0;
  const p = track(ops, "reflect", `mental model: ${vendorName}`, () =>
    client().reflect(
      BANK_ID,
      `Build an accounts-payable mental model of the vendor ${vendorName}: how reliable is its billing versus its contract, ` +
        `what recurring billing quirks or trends (with invoice numbers and dates) have we seen, and which finance-approved exceptions are active?`,
      { tags: [`vendor:${vendorId}`], tagsMatch: "any_strict", budget: "low", responseSchema: MENTAL_MODEL_SCHEMA, signal: t("reflect") },
    ),
  )
    .then((r) => {
      const s = (r.structured_output ?? {}) as Partial<MentalModel>;
      const model: MentalModel = {
        vendorId,
        reliabilityScore: typeof s.reliabilityScore === "number" ? s.reliabilityScore : 50,
        riskLevel: s.riskLevel ?? "medium",
        summary: s.summary || r.text || "No memories yet for this vendor.",
        recurringQuirks: s.recurringQuirks ?? [],
        activeExceptions: s.activeExceptions ?? [],
        contractHighlights: s.contractHighlights ?? [],
        generatedAt: new Date().toISOString(),
      };
      mentalModelCache.set(vendorId, { version, model });
      return model;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function hindsightPing(): Promise<{ ok: boolean; version?: string; error?: string }> {
  try {
    const v = await client().getVersion({ signal: AbortSignal.timeout(8000) });
    return { ok: true, version: v.api_version };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}
