// PDF invoice -> structured Invoice, and finance notes -> structured exceptions.

import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import type { Contract, Invoice, LearnedException, LlmMeta } from "./types";
import { generateJson } from "./llm";
import { LlmExceptionSchema, LlmExtractedInvoiceSchema } from "./schemas";
import { CONTRACTS, BUYER } from "./dataset";
import { matchRate } from "./rules";
import { slugify } from "./format";

export async function pdfToText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const pdf = await getDocumentProxy(bytes);
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  return { text: (Array.isArray(text) ? text.join("\n") : text).replace(/[ \t]+/g, " ").trim(), pages: totalPages };
}

/** Vendor master lookup: GSTIN first, then name. Unknown vendors get a new id. */
export function resolveVendor(name: string, gstin: string): { vendorId: string; known: boolean } {
  const g = gstin.toUpperCase();
  const byGstin = CONTRACTS.find((c) => c.gstin === g);
  if (byGstin) return { vendorId: byGstin.vendorId, known: true };
  const n = name.toLowerCase();
  const byName = CONTRACTS.find((c) => n.includes(c.vendorName.toLowerCase().split(" ")[0]));
  if (byName) return { vendorId: byName.vendorId, known: true };
  return { vendorId: slugify(name) || "unknown-vendor", known: false };
}

export async function invoiceFromText(text: string, forceFallback?: boolean): Promise<{ invoice: Invoice; meta: LlmMeta; knownVendor: boolean }> {
  const system = `You extract structured data from Indian GST tax invoices. Respond with ONLY JSON:
{
 "invoiceNo": string, "vendorName": string, "vendorGstin": string, "buyerName": string, "buyerGstin": string,
 "date": "YYYY-MM-DD", "poReference": string|null,
 "lineItems": [{ "description": string, "hsnSac": string, "quantity": number, "unitRate": number, "amount": number,
                 "kind": "base"|"surcharge"|"fee"|"goods"|"service", "pct": number|null, "poRate": number|null }],
 "subtotal": number, "cgst": number, "sgst": number, "igst": number, "total": number, "notes": string|null
}
Rules: all money as plain numbers in INR (no commas or symbols; "1,65,000" -> 165000). Amounts are pre-tax per line.
kind: "base" = core freight/transport charge, "surcharge" = fuel/other percentage surcharge (set pct), "fee" = one-time charge (migration, setup, installation, onboarding),
"goods" = physical products, "service" = recurring services/retainers. poRate = PO/contract unit rate if the invoice prints one, else null.
Missing GST components are 0. Convert dates like 11/12/2026 or 11-Dec-2026 to ISO (Indian DD/MM/YYYY order).`;
  const { data, meta } = await generateJson({
    system,
    user: `INVOICE TEXT (extracted from PDF):\n"""\n${text.slice(0, 12000)}\n"""`,
    schema: LlmExtractedInvoiceSchema,
    forceFallback,
    temperature: 0,
    timeoutMs: 30000,
  });
  const { vendorId, known } = resolveVendor(data.vendorName, data.vendorGstin);
  const contract = CONTRACTS.find((c) => c.vendorId === vendorId);
  const lineItems = data.lineItems.map((l) => {
    const line = { ...l, pct: l.pct ?? undefined, poRate: l.poRate ?? undefined };
    const sku = contract ? matchRate(line, contract)?.sku : undefined;
    return sku ? { ...line, sku } : line;
  });
  const invoice: Invoice = {
    id: `upload-${slugify(data.invoiceNo)}-${Date.now().toString(36)}`,
    invoiceNo: data.invoiceNo,
    vendorId,
    vendorName: contract?.vendorName ?? data.vendorName,
    vendorGstin: data.vendorGstin,
    buyerName: data.buyerName || BUYER.name,
    buyerGstin: data.buyerGstin || BUYER.gstin,
    date: data.date,
    month: 0,
    poReference: data.poReference,
    lineItems,
    subtotal: data.subtotal,
    cgst: data.cgst,
    sgst: data.sgst,
    igst: data.igst,
    total: data.total,
    notes: data.notes,
    source: "upload",
  };
  return { invoice, meta, knownVendor: known };
}

/** "GPU market prices rose; accept up to 12% variance until Q2" -> structured rule. */
export async function exceptionFromNote(
  inv: Invoice,
  note: string,
  contract: Contract | undefined,
  approvedOn: string,
  forceFallback?: boolean,
): Promise<{ exception: LearnedException; meta?: LlmMeta }> {
  // What actually varied on this invoice (used as defaults and as context for the LLM).
  const variances = contract
    ? inv.lineItems
        .map((l) => {
          const r = matchRate(l, contract);
          return r ? { sku: r.sku, label: r.label, keywords: r.keywords, variance: ((l.unitRate - r.rate) / r.rate) * 100 } : undefined;
        })
        .filter((x): x is NonNullable<typeof x> => !!x && x.variance > 0.5)
    : [];
  const top = variances.sort((a, b) => b.variance - a.variance)[0];
  const pctInNote = note.match(/(\d+(?:\.\d+)?)\s*%/);
  const fallback: LearnedException = {
    vendorId: inv.vendorId,
    appliesTo: top?.sku ?? inv.lineItems[0]?.description ?? "this vendor",
    keywords: top?.keywords ?? inv.lineItems[0]?.description.toLowerCase().split(/\s+/).slice(0, 2) ?? [],
    maxVariancePct: pctInNote ? Number(pctInNote[1]) : Math.ceil(top?.variance ?? 0),
    note,
    approvedOn,
    sourceInvoiceNo: inv.invoiceNo,
  };
  try {
    const { data, meta } = await generateJson({
      system: `Turn a finance manager's approval note into a structured accounts-payable exception rule. Respond ONLY with JSON:
{"appliesTo": string, "maxVariancePct": number, "validUntil": "YYYY-MM-DD" | null, "keywords": string[]}
appliesTo: one of the contract SKUs listed if the note is about that item, else a short item description.
maxVariancePct: the allowed % above the contracted rate (if the note gives none, use the observed variance rounded up).
validUntil: resolve relative periods against the approval date ${approvedOn}. Use Indian fiscal quarters (Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar); "until Qn" means the last day of the first quarter n that starts AFTER the approval date. null if open-ended.
keywords: 1-3 lowercase words that identify the item on future invoices.`,
      user: `Vendor: ${inv.vendorName}\nInvoice: ${inv.invoiceNo} (${inv.date})\nObserved variances: ${
        variances.map((v) => `${v.sku} (${v.label}) +${v.variance.toFixed(1)}%`).join("; ") || "none detected"
      }\nContract SKUs: ${contract?.rateCard.map((r) => r.sku).join(", ") ?? "unknown"}\nFinance note: "${note}"`,
      schema: LlmExceptionSchema,
      forceFallback,
      temperature: 0,
      timeoutMs: 10000,
    });
    return {
      exception: {
        ...fallback,
        appliesTo: data.appliesTo,
        maxVariancePct: data.maxVariancePct > 0 ? data.maxVariancePct : fallback.maxVariancePct,
        // A validity date before the approval itself is a parsing mistake — treat as open-ended.
        validUntil: data.validUntil && data.validUntil > approvedOn ? data.validUntil : undefined,
        keywords: data.keywords.length ? data.keywords.map((k) => k.toLowerCase()) : fallback.keywords,
      },
      meta,
    };
  } catch {
    return { exception: fallback };
  }
}
