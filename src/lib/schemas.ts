// zod schemas: validate API inputs and every LLM response.

import { z } from "zod";

const num = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(/[^0-9.-]/g, "")) : v), z.number().finite());
const optNum = z.preprocess(
  (v) => (v === null || v === "" ? undefined : typeof v === "string" ? Number(v.replace(/[^0-9.-]/g, "")) : v),
  z.number().finite().optional(),
);

export const LineItemSchema = z.object({
  description: z.string().min(1),
  hsnSac: z.preprocess((v) => (v == null ? "" : String(v)), z.string()),
  quantity: num,
  unitRate: num,
  amount: num,
  kind: z.preprocess(
    (v) => (typeof v === "string" ? v.toLowerCase() : v),
    z.enum(["base", "surcharge", "fee", "goods", "service"]).catch("service"),
  ),
  sku: z.string().optional(),
  pct: optNum,
  poRate: optNum,
});

export const InvoiceSchema = z.object({
  id: z.string().min(1),
  invoiceNo: z.string().min(1),
  vendorId: z.string().min(1),
  vendorName: z.string().min(1),
  vendorGstin: z.string(),
  buyerName: z.string(),
  buyerGstin: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  month: z.number().int().min(0).max(12),
  poReference: z.string().optional(),
  lineItems: z.array(LineItemSchema).min(1),
  subtotal: num,
  cgst: num,
  sgst: num,
  igst: num,
  total: num,
  notes: z.string().optional(),
  source: z.enum(["dataset", "upload"]),
  scenario: z
    .object({
      role: z.enum(["history", "pending", "trap"]),
      label: z.string().optional(),
      historyStatus: z.enum(["paid", "pending-review"]).optional(),
    })
    .optional(),
});

const verdict = z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.enum(["GREEN", "YELLOW", "RED"]));
const severity = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.enum(["info", "warn", "critical"]).catch("info"),
);

export const LlmAnalysisSchema = z.object({
  verdict,
  headline: z.string().min(1),
  summary: z.string().min(1),
  findings: z
    .array(z.object({ title: z.string(), detail: z.string(), severity }))
    .default([]),
  disputeEmail: z
    .object({ subject: z.string().min(1), body: z.string().min(1) })
    .nullable()
    .optional(),
});
export type LlmAnalysis = z.infer<typeof LlmAnalysisSchema>;

export const LlmExtractedInvoiceSchema = z.object({
  invoiceNo: z.string().min(1),
  vendorName: z.string().min(1),
  vendorGstin: z.preprocess((v) => (v == null ? "" : String(v).toUpperCase().replace(/\s/g, "")), z.string()),
  buyerName: z.preprocess((v) => (v == null ? "" : String(v)), z.string()),
  buyerGstin: z.preprocess((v) => (v == null ? "" : String(v).toUpperCase().replace(/\s/g, "")), z.string()),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  poReference: z.preprocess((v) => (v == null ? undefined : String(v)), z.string().optional()),
  lineItems: z.array(LineItemSchema.omit({ sku: true })).min(1),
  subtotal: num,
  cgst: optNum.transform((v) => v ?? 0),
  sgst: optNum.transform((v) => v ?? 0),
  igst: optNum.transform((v) => v ?? 0),
  total: num,
  notes: z.preprocess((v) => (v == null ? undefined : String(v)), z.string().optional()),
});

export const LlmExceptionSchema = z.object({
  appliesTo: z.string().min(1),
  maxVariancePct: num,
  validUntil: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()).optional(),
  keywords: z.array(z.string()).default([]),
});

export const AnalyzeRequestSchema = z.object({
  invoice: InvoiceSchema,
  mode: z.enum(["stateless", "hindsight"]),
  forceFallback: z.boolean().optional(),
});

export const FeedbackRequestSchema = z.object({
  invoice: InvoiceSchema,
  action: z.enum(["approve", "approve_remember", "hold"]),
  note: z.string().max(600).optional(),
  /** Simulator clock (YYYY-MM-DD): when the decision is made. Defaults to today. */
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  forceFallback: z.boolean().optional(),
});

export const SeedRequestSchema = z.object({
  month: z.number().int().min(1).max(6).optional(),
  reset: z.boolean().optional(),
});
