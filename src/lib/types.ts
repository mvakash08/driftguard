// Shared domain types for DriftGuard.

export type Verdict = "GREEN" | "YELLOW" | "RED";
export type AnalysisMode = "stateless" | "hindsight";
export type LineKind = "base" | "surcharge" | "fee" | "goods" | "service";

export interface LineItem {
  description: string;
  hsnSac: string;
  quantity: number;
  unitRate: number; // INR, pre-tax
  amount: number; // INR, pre-tax
  kind: LineKind;
  /** Contract SKU this line maps to (dataset invoices; uploads are matched by keywords). */
  sku?: string;
  /** For surcharges: the percentage billed on the base. */
  pct?: number;
  /** Rate printed on the buyer's PO, if the invoice shows one. */
  poRate?: number;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  vendorId: string;
  vendorName: string;
  vendorGstin: string;
  buyerName: string;
  buyerGstin: string;
  date: string; // YYYY-MM-DD
  month: number; // simulator month 1..6 (0 = uploaded / outside the timeline)
  poReference?: string;
  lineItems: LineItem[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  notes?: string;
  source: "dataset" | "upload";
  scenario?: {
    role: "history" | "pending" | "trap";
    label?: string;
    historyStatus?: "paid" | "pending-review";
  };
}

export interface RateCardEntry {
  sku: string;
  label: string;
  keywords: string[];
  rate: number;
}

export interface Contract {
  vendorId: string;
  vendorName: string;
  gstin: string;
  category: string;
  hsnSac: string;
  contractRef: string;
  effectiveFrom: string;
  paymentTerms: string;
  gstRatePct: number;
  rateCard: RateCardEntry[];
  maxSurchargePct?: number;
  billingNotes: string[];
  contactEmail: string;
}

/** A human-approved exception learned via "Approve & Remember". */
export interface LearnedException {
  vendorId: string;
  appliesTo: string; // SKU or free-text scope
  keywords: string[];
  maxVariancePct: number;
  validUntil?: string;
  note: string;
  approvedOn: string;
  sourceInvoiceNo?: string;
}

export type FindingSeverity = "info" | "warn" | "critical";

export interface Finding {
  code: string;
  severity: FindingSeverity;
  title: string;
  detail: string;
  /** Where the evidence came from — makes memory visible in the UI. */
  source: "invoice" | "memory" | "llm";
  amountAtRisk?: number;
}

export interface MemoryFact {
  id: string;
  text: string;
  type?: string | null;
  date?: string | null;
  documentId?: string | null;
  tags?: string[];
  kind?: string;
}

export interface HindsightOp {
  op: "retain" | "recall" | "reflect" | "listMemories" | "createBank" | "deleteBank";
  ms: number;
  detail: string;
  ok: boolean;
}

export interface SurchargePoint {
  invoiceNo: string;
  date: string;
  pct: number;
  current?: boolean;
}

export interface LlmMeta {
  provider: "groq" | "gemini" | "none";
  model: string;
  ms: number;
  fallbackReason?: string;
}

export interface AnalysisResult {
  invoiceId: string;
  mode: AnalysisMode;
  verdict: Verdict;
  headline: string;
  summary: string;
  findings: Finding[];
  recalled: MemoryFact[];
  appliedExceptions: LearnedException[];
  surchargeTrend?: SurchargePoint[];
  surchargeCap?: number;
  amountAtRisk: number;
  disputeEmail?: { to: string; subject: string; body: string };
  mentalModelUsed?: string;
  llm: LlmMeta;
  ops: HindsightOp[];
  ms: number;
}

export interface MentalModel {
  vendorId: string;
  reliabilityScore: number;
  riskLevel: "low" | "medium" | "high";
  summary: string;
  recurringQuirks: string[];
  activeExceptions: string[];
  contractHighlights: string[];
  generatedAt: string;
}
