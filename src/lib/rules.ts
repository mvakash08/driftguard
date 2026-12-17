// Deterministic AP checks.
//  - invoiceChecks: what any stateless scanner can verify from the document alone.
//  - memoryChecks:  checks that are only possible with Hindsight memory. They use
//    ONLY the contract / invoice / exception payloads returned by recall(), never
//    the local dataset — an empty bank means these checks have nothing to go on.

import type { Contract, Finding, Invoice, LearnedException, LineItem, RateCardEntry, SurchargePoint, Verdict } from "./types";
import type { RecalledDoc } from "./hindsight";
import { fmtDate, inr, round2 } from "./format";

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function verdictFrom(findings: Finding[]): Verdict {
  if (findings.some((f) => f.severity === "critical")) return "RED";
  if (findings.some((f) => f.severity === "warn")) return "YELLOW";
  return "GREEN";
}

export function worst(a: Verdict, b: Verdict): Verdict {
  const rank = { GREEN: 0, YELLOW: 1, RED: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

// ---------------------------------------------------------------------------
// Stateless, document-only checks

export function invoiceChecks(inv: Invoice): Finding[] {
  const f: Finding[] = [];
  const tol = 1.01;

  inv.lineItems.forEach((l, i) => {
    const expected = l.quantity * l.unitRate;
    if (Math.abs(expected - l.amount) > tol && l.kind !== "surcharge") {
      f.push({
        code: "LINE_MATH",
        severity: "critical",
        title: `Line ${i + 1} arithmetic error`,
        detail: `${l.quantity} x ${inr(l.unitRate)} = ${inr(expected)}, but ${inr(l.amount)} was billed.`,
        source: "invoice",
        amountAtRisk: round2(l.amount - expected),
      });
    }
  });

  const sum = inv.lineItems.reduce((s, l) => s + l.amount, 0);
  if (Math.abs(sum - inv.subtotal) > tol) {
    f.push({
      code: "SUBTOTAL",
      severity: "critical",
      title: "Subtotal does not match line items",
      detail: `Line items add up to ${inr(sum)} but subtotal shows ${inr(inv.subtotal)}.`,
      source: "invoice",
      amountAtRisk: round2(inv.subtotal - sum),
    });
  }

  const vendorState = inv.vendorGstin.slice(0, 2);
  const buyerState = inv.buyerGstin.slice(0, 2);
  const intraState = vendorState === buyerState;
  const tax = inv.cgst + inv.sgst + inv.igst;
  const effRate = inv.subtotal > 0 ? (tax / inv.subtotal) * 100 : 0;
  if (inv.subtotal > 0 && ![5, 12, 18, 28].some((r) => Math.abs(effRate - r) < 0.15)) {
    f.push({
      code: "GST_RATE",
      severity: "warn",
      title: "Unusual GST rate",
      detail: `Tax is ${effRate.toFixed(2)}% of the taxable value; expected a standard slab (5/12/18/28%).`,
      source: "invoice",
    });
  }
  if (intraState && inv.igst > 0) {
    f.push({
      code: "GST_SPLIT",
      severity: "warn",
      title: "IGST charged on an intra-state supply",
      detail: `Vendor and buyer are both in state code ${vendorState}; CGST + SGST expected, not IGST.`,
      source: "invoice",
    });
  }
  if (!intraState && (inv.cgst > 0 || inv.sgst > 0)) {
    f.push({
      code: "GST_SPLIT",
      severity: "warn",
      title: "CGST/SGST charged on an inter-state supply",
      detail: `Vendor state ${vendorState} differs from buyer state ${buyerState}; IGST expected.`,
      source: "invoice",
    });
  }
  if (Math.abs(inv.cgst - inv.sgst) > tol) {
    f.push({ code: "GST_SPLIT", severity: "warn", title: "CGST and SGST differ", detail: `CGST ${inr(inv.cgst)} vs SGST ${inr(inv.sgst)}.`, source: "invoice" });
  }
  if (Math.abs(inv.subtotal + tax - inv.total) > tol) {
    f.push({
      code: "TOTAL",
      severity: "critical",
      title: "Invoice total mismatch",
      detail: `Subtotal + GST = ${inr(inv.subtotal + tax)}, but total billed is ${inr(inv.total)}.`,
      source: "invoice",
      amountAtRisk: round2(inv.total - inv.subtotal - tax),
    });
  }
  if (!GSTIN_RE.test(inv.vendorGstin)) {
    f.push({ code: "GSTIN", severity: "warn", title: "Vendor GSTIN format invalid", detail: `"${inv.vendorGstin}" is not a valid 15-character GSTIN.`, source: "invoice" });
  }
  for (const l of inv.lineItems) {
    if (l.poRate !== undefined && l.unitRate > l.poRate + 0.5) {
      const v = ((l.unitRate - l.poRate) / l.poRate) * 100;
      f.push({
        code: "PO_RATE",
        severity: "warn",
        title: "Unit rate above PO rate printed on invoice",
        detail: `"${l.description}" billed at ${inr(l.unitRate)} vs PO rate ${inr(l.poRate)} (+${v.toFixed(1)}%).`,
        source: "invoice",
        amountAtRisk: round2((l.unitRate - l.poRate) * l.quantity),
      });
    }
  }
  return f;
}

/** Document checks that passed, shown as green ticks and handed to the LLM as verified facts. */
export function passedChecks(inv: Invoice, failed: Finding[]): Finding[] {
  const has = (code: string) => failed.some((x) => x.code === code);
  const intra = inv.vendorGstin.slice(0, 2) === inv.buyerGstin.slice(0, 2);
  const tax = inv.cgst + inv.sgst + inv.igst;
  const rate = inv.subtotal > 0 ? Math.round((tax / inv.subtotal) * 100) : 0;
  const out: Finding[] = [];
  const pass = (code: string, title: string, detail: string) => out.push({ code, severity: "info", title, detail, source: "invoice" });
  if (!has("LINE_MATH") && !has("SUBTOTAL") && !has("TOTAL")) pass("PASS_MATH", "Arithmetic correct", "Line amounts, subtotal and total reconcile.");
  if (!has("GST_RATE") && !has("GST_SPLIT")) pass("PASS_GST", `GST ${rate}% ${intra ? "CGST+SGST" : "IGST"} correct`, `${intra ? "Intra-state supply: CGST + SGST" : "Inter-state supply: IGST"} at ${rate}%.`);
  if (!has("GSTIN")) pass("PASS_GSTIN", "GSTIN format valid", `Vendor GSTIN ${inv.vendorGstin} is a well-formed 15-character GSTIN.`);
  if (inv.lineItems.every((l) => l.hsnSac)) pass("PASS_HSN", "HSN/SAC present", "Every line carries an HSN/SAC code.");
  return out;
}

// ---------------------------------------------------------------------------
// Memory-powered checks

function norm(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["the", "of", "and", "for", "on", "in", "services", "service", "charges", "charge"].includes(w));
}
function similarity(a: string, b: string): number {
  const A = new Set(norm(a));
  const B = new Set(norm(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
function digits(s: string): string {
  return (s.match(/\d+/g) ?? []).sort().join(",");
}

export function matchRate(line: LineItem, contract: Contract): RateCardEntry | undefined {
  if (line.sku) {
    const bySku = contract.rateCard.find((r) => r.sku === line.sku);
    if (bySku) return bySku;
  }
  const d = line.description.toLowerCase();
  return contract.rateCard.find((r) => r.keywords.some((k) => d.includes(k)));
}

function exceptionInScope(ex: LearnedException, line: LineItem, rate: RateCardEntry | undefined): boolean {
  const scope = ex.appliesTo.toLowerCase();
  if (rate && (scope === rate.sku.toLowerCase() || scope.includes(rate.sku.toLowerCase()))) return true;
  const d = line.description.toLowerCase();
  return ex.keywords.some((k) => k && d.includes(k.toLowerCase()));
}

function surchargePct(inv: Invoice, l: LineItem): number {
  if (typeof l.pct === "number") return l.pct;
  const base = inv.lineItems.filter((x) => x.kind === "base").reduce((s, x) => s + x.amount, 0);
  return base > 0 ? round2((l.amount / base) * 100) : 0;
}

export interface MemoryCheckResult {
  findings: Finding[];
  appliedExceptions: LearnedException[];
  contract?: Contract;
  exceptions: LearnedException[];
  pastInvoices: Array<{ invoice: Invoice; status?: string }>;
  surchargeTrend?: SurchargePoint[];
}

export function memoryChecks(inv: Invoice, docs: RecalledDoc[]): MemoryCheckResult {
  const findings: Finding[] = [];
  const appliedExceptions: LearnedException[] = [];

  // Newest contract in memory wins (policy overrides: a newer agreement supersedes older terms).
  const contract = docs
    .filter((d) => d.kind === "contract")
    .map((d) => d.payload as Contract)
    .filter((c) => c.vendorId === inv.vendorId)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  const exceptions = docs.filter((d) => d.kind === "exception").map((d) => d.payload as LearnedException);
  const pastInvoices = docs
    .filter((d) => d.kind === "invoice")
    .map((d) => ({ invoice: d.payload as Invoice, status: d.status }))
    .filter((p) => p.invoice?.invoiceNo && p.invoice.vendorId === inv.vendorId)
    .sort((a, b) => a.invoice.date.localeCompare(b.invoice.date));
  // Temporal memory: compare only against invoices dated on or before this one, so re-checking a
  // July invoice is not judged by what the vendor billed in November.
  const others = pastInvoices.filter((p) => p.invoice.invoiceNo !== inv.invoiceNo && p.invoice.date <= inv.date);

  if (!contract) {
    findings.push({
      code: "NO_CONTRACT_MEMORY",
      severity: "warn",
      title: "No contract terms in memory for this vendor",
      detail:
        pastInvoices.length === 0
          ? "Hindsight has no memories for this vendor yet. Run the 6-month simulator (or approve invoices) so DriftGuard can learn its contract and billing history."
          : "Past invoices exist but no signed contract was recalled; rates cannot be enforced.",
      source: "memory",
    });
  }

  // 1) Same invoice number seen before.
  const sameNo = pastInvoices.find((p) => p.invoice.invoiceNo === inv.invoiceNo);
  if (sameNo) {
    const identical = Math.abs(sameNo.invoice.total - inv.total) < 1 && sameNo.invoice.date === inv.date;
    findings.push({
      code: identical ? "ALREADY_PROCESSED" : "INVOICE_NO_REUSED",
      severity: identical ? "info" : "critical",
      title: identical ? "Invoice already in memory" : "Invoice number reused with different amounts",
      detail: identical
        ? `${inv.invoiceNo} was processed on ${fmtDate(sameNo.invoice.date)} (status: ${sameNo.status ?? "recorded"}).`
        : `${inv.invoiceNo} was previously billed on ${fmtDate(sameNo.invoice.date)} for ${inr(sameNo.invoice.total)}; this copy totals ${inr(inv.total)}.`,
      source: "memory",
      amountAtRisk: identical ? undefined : inv.total,
    });
  }

  // 2) Duplicate one-time fees billed again under a new invoice number.
  for (const l of inv.lineItems.filter((x) => x.kind === "fee")) {
    let best: { inv: Invoice; line: LineItem; status?: string; score: number } | undefined;
    for (const p of others) {
      for (const pl of p.invoice.lineItems) {
        if (pl.kind !== "fee" || Math.abs(pl.amount - l.amount) > 1) continue;
        const score = similarity(pl.description, l.description);
        if (score >= 0.5 && digits(pl.description) === digits(l.description) && (!best || score > best.score)) {
          best = { inv: p.invoice, line: pl, status: p.status, score };
        }
      }
    }
    if (best) {
      findings.push({
        code: "DUPLICATE_FEE",
        severity: "critical",
        title: "Duplicate one-time charge",
        detail: `"${l.description}" (${inr(l.amount)}) was already billed as "${best.line.description}" on ${best.inv.invoiceNo} dated ${fmtDate(best.inv.date)} (status: ${best.status ?? "paid"}).`,
        source: "memory",
        amountAtRisk: l.amount,
      });
    }
  }

  const trend: SurchargePoint[] = [];
  if (contract) {
    surchargeChecks(contract);
    rateChecks(contract);
  }
  trend.sort((a, b) => a.date.localeCompare(b.date));
  return {
    findings,
    appliedExceptions,
    contract,
    exceptions,
    pastInvoices,
    surchargeTrend: trend.length > 1 ? trend : undefined,
  };

  // 3) Surcharge vs contract cap, plus the multi-month creep trend.
  function surchargeChecks(contract: Contract) {
    const cap = contract.maxSurchargePct;
    const surcharges = inv.lineItems.filter((l) => l.kind === "surcharge");
    if (surcharges.length && cap !== undefined) {
      let historicExcess = 0;
      const overbilledInvoices: string[] = [];
      for (const p of others) {
        const s = p.invoice.lineItems.find((l) => l.kind === "surcharge");
        if (!s) continue;
        const pctv = surchargePct(p.invoice, s);
        trend.push({ invoiceNo: p.invoice.invoiceNo, date: p.invoice.date, pct: pctv });
        if (pctv > cap + 0.05) {
          const base = p.invoice.lineItems.filter((x) => x.kind === "base").reduce((a, x) => a + x.amount, 0);
          historicExcess += s.amount - (base * cap) / 100;
          overbilledInvoices.push(p.invoice.invoiceNo);
        }
      }
      for (const s of surcharges) {
        const pctv = surchargePct(inv, s);
        trend.push({ invoiceNo: inv.invoiceNo, date: inv.date, pct: pctv, current: true });
        if (pctv > cap + 0.05) {
          const base = inv.lineItems.filter((x) => x.kind === "base").reduce((a, x) => a + x.amount, 0);
          const excess = round2(s.amount - (base * cap) / 100);
          findings.push({
            code: "SURCHARGE_CAP",
            severity: "critical",
            title: `Fuel surcharge ${pctv.toFixed(1)}% breaches ${cap}% contract cap`,
            detail: `${contract.contractRef} caps fuel surcharge at ${cap}% of base. This invoice bills ${pctv.toFixed(1)}% (${inr(s.amount)}); ${inr(excess)} is over the cap.`,
            source: "memory",
            amountAtRisk: excess,
          });
        }
      }
      if (overbilledInvoices.length >= 2) {
        const sorted = [...trend].sort((a, b) => a.date.localeCompare(b.date));
        findings.push({
          code: "SILENT_CREEP",
          severity: "critical",
          title: `Silent surcharge creep across ${overbilledInvoices.length} past invoices`,
          detail: `Memory shows the surcharge drifting ${sorted.map((t) => t.pct.toFixed(1) + "%").join(" -> ")}. Past over-cap billing on ${overbilledInvoices.join(", ")} totals ${inr(round2(historicExcess))}, recoverable from the vendor.`,
          source: "memory",
          amountAtRisk: round2(historicExcess),
        });
      }
    }
  }

  // 4) Unit rates vs contract rate card, honouring learned exceptions.
  function rateChecks(contract: Contract) {
    for (const l of inv.lineItems) {
      if (l.kind === "surcharge") continue;
      const rate = matchRate(l, contract);
      if (!rate) {
        if (l.kind === "fee" || l.kind === "goods" || l.kind === "service") {
          findings.push({
            code: "OFF_CONTRACT",
            severity: "warn",
            title: "Item not on the contract rate card",
            detail: `"${l.description}" (${inr(l.amount)}) has no contracted rate in ${contract.contractRef}. Needs approval.`,
            source: "memory",
            amountAtRisk: l.amount,
          });
        }
        continue;
      }
      const variance = ((l.unitRate - rate.rate) / rate.rate) * 100;
      if (variance <= 0.5) continue;
      const inScope = exceptions.filter((ex) => exceptionInScope(ex, l, rate));
      const covering = inScope.find((ex) => (!ex.validUntil || ex.validUntil >= inv.date) && variance <= ex.maxVariancePct + 0.01);
      const nearMiss = covering ? undefined : inScope[0];
      if (covering) {
        if (!appliedExceptions.includes(covering)) appliedExceptions.push(covering);
        findings.push({
          code: "EXCEPTION_APPLIED",
          severity: "info",
          title: `+${variance.toFixed(1)}% covered by a learned exception`,
          detail: `"${l.description}" at ${inr(l.unitRate)} vs contract ${inr(rate.rate)}. Finance approved up to +${covering.maxVariancePct}% on ${fmtDate(covering.approvedOn)}: "${covering.note}"`,
          source: "memory",
        });
        continue;
      }
      const priorHike = others.find((p) =>
        p.invoice.lineItems.some((pl) => matchRate(pl, contract)?.sku === rate.sku && pl.unitRate > rate.rate * 1.005),
      );
      findings.push({
        code: "RATE_VARIANCE",
        severity: variance > 25 ? "critical" : "warn",
        title: `Unit price +${variance.toFixed(1)}% above contract rate`,
        detail:
          `"${l.description}" billed at ${inr(l.unitRate)} vs ${contract.contractRef} rate ${inr(rate.rate)}. ` +
          (nearMiss
            ? nearMiss.validUntil && nearMiss.validUntil < inv.date
              ? ` A learned exception (up to +${nearMiss.maxVariancePct}%) expired on ${fmtDate(nearMiss.validUntil)}.`
              : ` The learned exception only allows up to +${nearMiss.maxVariancePct}%.`
            : " No finance-approved exception in memory covers this.") +
          (priorHike ? ` Vendor previously billed a hike on ${priorHike.invoice.invoiceNo} (${fmtDate(priorHike.invoice.date)}, status: ${priorHike.status ?? "recorded"}).` : ""),
        source: "memory",
        amountAtRisk: round2((l.unitRate - rate.rate) * l.quantity),
      });
    }
  }
}
