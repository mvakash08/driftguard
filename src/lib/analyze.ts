// The DriftGuard agent: Stateless vs Hindsight-powered invoice triage.

import "server-only";
import { after } from "next/server";
import type { AnalysisResult, Finding, HindsightOp, Invoice, LearnedException, LlmMeta, MentalModel, Verdict } from "./types";
import { invoiceChecks, memoryChecks, passedChecks, verdictFrom } from "./rules";
import { cachedMentalModel, recallVendor, reflectVendor, type VendorRecall } from "./hindsight";
import { generateJson, LlmUnavailableError } from "./llm";
import { LlmAnalysisSchema, type LlmAnalysis } from "./schemas";
import { fmtDate, inr, rs } from "./format";

function invoiceForPrompt(inv: Invoice): string {
  const { scenario: _s, id: _i, source: _src, month: _m, ...rest } = inv;
  return JSON.stringify(rest, null, 1);
}

const SEVERITY_TEXT = { info: "INFO", warn: "WARN", critical: "CRITICAL" } as const;
function findingsForPrompt(f: Finding[]): string {
  return f.length ? f.map((x) => `- [${SEVERITY_TEXT[x.severity]}] ${x.title}: ${x.detail}`).join("\n") : "- none";
}

const OUTPUT_SPEC = `Respond with ONLY a JSON object:
{
  "verdict": "GREEN" | "YELLOW" | "RED",
  "headline": "max 12 words",
  "summary": "2-3 sentences for the finance manager, cite invoice numbers, dates and INR amounts",
  "findings": [{ "title": string, "detail": string, "severity": "info" | "warn" | "critical" }],
  "disputeEmail": { "subject": string, "body": string } | null
}
GREEN = pay, YELLOW = needs a human decision, RED = hold payment and dispute.`;

// ---------------------------------------------------------------------------

export async function analyzeInvoice(
  inv: Invoice,
  mode: "stateless" | "hindsight",
  opts: { forceFallback?: boolean } = {},
): Promise<AnalysisResult> {
  const started = Date.now();
  return mode === "stateless" ? stateless(inv, opts, started) : hindsight(inv, opts, started);
}

async function stateless(inv: Invoice, opts: { forceFallback?: boolean }, started: number): Promise<AnalysisResult> {
  const det = invoiceChecks(inv);
  const passed = passedChecks(inv, det);
  const system =
    "You are a conventional, stateless invoice-validation scanner used by an Indian accounts payable team. " +
    "You only see the single invoice in front of you: no vendor contract, no purchase history, no memory. " +
    "Check arithmetic, GST rate and CGST/SGST vs IGST split, GSTIN format, HSN/SAC presence, and any PO rate printed on the invoice. " +
    "Do NOT speculate about whether prices or surcharges are reasonable — without a contract you cannot know; only flag what the document itself proves wrong. " +
    "If the arithmetic and GST are correct and nothing on the document contradicts itself, the verdict is GREEN.\n" +
    OUTPUT_SPEC +
    "\ndisputeEmail must be null.";
  const user = `INVOICE:\n${invoiceForPrompt(inv)}\n\nVERIFIED BY CODE — do not dispute these:\n${findingsForPrompt(passed)}\n\nPROBLEMS FOUND BY CODE:\n${findingsForPrompt(det)}`;

  const { llm, meta } = await safeLlm(system, user, opts.forceFallback);
  const detVerdict = verdictFrom(det);
  // Same guardrail as Hindsight mode: the LLM can only escalate GREEN -> YELLOW with a critical finding.
  const verdict: Verdict = detVerdict === "GREEN" && llmIssues(llm, [...det, ...passed]).some((f) => f.severity === "critical") ? "YELLOW" : detVerdict;
  const findings = [...det, ...llmFindings(llm, [...det, ...passed]), ...passed];
  return {
    invoiceId: inv.id,
    mode: "stateless",
    verdict,
    headline: llm && llm.verdict === verdict ? llm.headline : defaultHeadline(verdict, findings, false),
    summary: llm?.summary ?? "Document-only checks (arithmetic, GST, GSTIN, PO rate) — the LLM was unavailable.",
    findings,
    recalled: [],
    appliedExceptions: [],
    amountAtRisk: sumRisk(findings),
    llm: meta,
    ops: [],
    ms: Date.now() - started,
  };
}

async function hindsight(inv: Invoice, opts: { forceFallback?: boolean }, started: number): Promise<AnalysisResult> {
  const ops: HindsightOp[] = [];
  const query =
    `${inv.vendorName} invoices and billing history: ` +
    inv.lineItems.map((l) => l.description).join("; ") +
    ". Contract rates, surcharge percentages over time, repeated or one-time charges, approved exceptions.";

  // The vendor mental model comes from reflect(), which takes ~10 s, so it is never on the
  // critical path: use the cached one (warmed by the simulator / Memory Inspector) and, if
  // it is stale, refresh it in the background for the next invoice.
  const mm: MentalModel | undefined = cachedMentalModel(inv.vendorId);
  // after(): on serverless the refresh keeps running once the response is sent.
  if (!mm) after(() => reflectVendor(inv.vendorId, inv.vendorName, []).then(() => undefined, () => undefined));
  let recall: VendorRecall;
  try {
    recall = await recallVendor(inv.vendorId, query, ops);
  } catch (e) {
    recall = { facts: [], docs: [] };
    ops.push({ op: "recall", ms: 0, detail: `recall unavailable: ${e instanceof Error ? e.message : e}`, ok: false });
  }
  const mem = memoryChecks(inv, recall.docs);
  // With the contract recalled from memory, the rate-card check (which honours learned
  // exceptions) supersedes the document-only "PO rate printed on invoice" check.
  const doc = invoiceChecks(inv).filter((f) => !(mem.contract && f.code === "PO_RATE"));
  const det = [...doc, ...mem.findings];
  const passed = passedChecks(inv, doc);
  const detVerdict = verdictFrom(det);

  const memoryBlock = recall.facts.length
    ? recall.facts
        .slice(0, 24)
        .map((f) => `- (${f.kind ?? f.type ?? "fact"}${f.date ? ", " + f.date.slice(0, 10) : ""}) ${f.text.slice(0, 240)}`)
        .join("\n")
    : "- (no memories recalled for this vendor)";
  const contactEmail = mem.contract?.contactEmail ?? `accounts@${inv.vendorId}.example`;

  const system =
    "You are DriftGuard, an autonomous accounts payable agent for Nizam Fresh Retail Pvt Ltd (Hyderabad) with long-term memory powered by Hindsight. " +
    "You compare each invoice against what memory says about the vendor: signed contract terms, every past invoice, multi-month trends, and exceptions that finance approved earlier. " +
    "A deterministic rules engine has already evaluated the invoice against recalled memory; its verdict is authoritative — explain it, cite evidence from memory (invoice numbers, dates, INR amounts), " +
    "and only add genuinely new observations. When a finance-approved exception covers a variance, say so explicitly — that is the agent having learned. Amounts are INR; format like Rs 1,65,000.\n" +
    OUTPUT_SPEC +
    `\nIf the verdict is RED, disputeEmail is REQUIRED: a firm, professional email to the vendor (${contactEmail}) from "Accounts Payable, Nizam Fresh Retail Pvt Ltd" that cites the contract clause, EVERY critical rules-engine finding (including historical over-billing on earlier invoices, listed by invoice number and date), the INR amount for each, and the TOTAL AMOUNT TO RECOVER; it asks for a credit note before payment is released. Otherwise disputeEmail is null.`;
  const user = [
    `INVOICE UNDER REVIEW:\n${invoiceForPrompt(inv)}`,
    `RECALLED MEMORIES (Hindsight recall, vendor-scoped):\n${memoryBlock}`,
    mm ? `VENDOR MENTAL MODEL (Hindsight reflect):\nReliability ${mm.reliabilityScore}/100, risk ${mm.riskLevel}. ${mm.summary}\nQuirks: ${mm.recurringQuirks.join("; ") || "none"}\nActive exceptions: ${mm.activeExceptions.join("; ") || "none"}` : "",
    `VERIFIED BY CODE — do not dispute these:\n${findingsForPrompt(passed)}`,
    `RULES ENGINE FINDINGS (grounded in recalled memory):\n${findingsForPrompt(det)}`,
    `RULES ENGINE VERDICT: ${detVerdict}`,
    detVerdict === "RED" ? `TOTAL AMOUNT TO RECOVER (current + historical over-billing): ${rs(sumRisk(det))}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const { llm, meta } = await safeLlm(system, user, opts.forceFallback);

  // The rules verdict is authoritative; the LLM may only escalate GREEN -> YELLOW with a critical finding
  // of its own, and never overrides a finance-approved exception.
  let verdict: Verdict = detVerdict;
  if (llm && detVerdict === "GREEN" && mem.appliedExceptions.length === 0 && llmIssues(llm, [...det, ...passed]).some((f) => f.severity === "critical")) {
    verdict = "YELLOW";
  }
  const findings = [...det, ...llmFindings(llm, [...det, ...passed]), ...passed];
  const amountAtRisk = sumRisk(findings);
  const disputeEmail =
    verdict === "RED"
      ? {
          to: contactEmail,
          subject: llm?.disputeEmail?.subject ?? `Payment hold and credit note request: ${inv.invoiceNo}`,
          body: llm?.disputeEmail?.body ?? templateEmail(inv, findings, mem.contract?.contractRef),
        }
      : undefined;

  return {
    invoiceId: inv.id,
    mode: "hindsight",
    verdict,
    headline: llm && llm.verdict === verdict ? llm.headline : defaultHeadline(verdict, findings, mem.appliedExceptions.length > 0),
    summary:
      llm?.summary ??
      `Rules engine evaluated ${recall.facts.length} recalled memories: ${det.filter((f) => f.severity !== "info").length} issue(s) found.`,
    findings,
    recalled: recall.facts.slice(0, 30),
    appliedExceptions: mem.appliedExceptions as LearnedException[],
    surchargeTrend: mem.surchargeTrend,
    surchargeCap: mem.contract?.maxSurchargePct,
    amountAtRisk,
    disputeEmail,
    mentalModelUsed: mm ? `${mm.reliabilityScore}/100 · ${mm.riskLevel} risk` : undefined,
    llm: meta,
    ops,
    ms: Date.now() - started,
  };
}

// ---------------------------------------------------------------------------

async function safeLlm(system: string, user: string, forceFallback?: boolean): Promise<{ llm?: LlmAnalysis; meta: LlmMeta }> {
  try {
    const { data, meta } = await generateJson({ system, user, schema: LlmAnalysisSchema, forceFallback, temperature: 0.1 });
    return { llm: data, meta };
  } catch (e) {
    const reason = e instanceof LlmUnavailableError || e instanceof Error ? e.message : String(e);
    return { meta: { provider: "none", model: "rules-only", ms: 0, fallbackReason: reason.slice(0, 400) } };
  }
}

/** LLM observations are shown as AI notes, capped at "warn" so they never hold a payment on their own. */
/**
 * LLM issues that survive grounding: non-info, not contradicting a check the code
 * already verified (e.g. a hallucinated "malformed GSTIN"), not duplicating a rule finding.
 */
function llmIssues(llm: LlmAnalysis | undefined, det: Finding[]): LlmAnalysis["findings"] {
  if (!llm) return [];
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const known = det.filter((d) => !d.code.startsWith("PASS_")).map((d) => words(d.title));
  const duplicate = (title: string) => {
    const w = words(title);
    return known.some((k) => [...w].filter((x) => k.has(x)).length >= 2);
  };
  const verifiedTopics = /gstin|arithmetic|math|calculation|hsn|\bsac\b|gst (rate|split|calc)|cgst|sgst|igst/i;
  const verified = det.some((d) => d.code.startsWith("PASS_"));
  return llm.findings
    .filter((f) => f.severity !== "info")
    .filter((f) => !(verified && verifiedTopics.test(f.title + " " + f.detail.slice(0, 80))))
    .filter((f) => !duplicate(f.title));
}

function llmFindings(llm: LlmAnalysis | undefined, det: Finding[]): Finding[] {
  return llmIssues(llm, det)
    .slice(0, 4)
    .map((f) => ({
      code: "LLM_NOTE",
      severity: f.severity === "critical" ? "warn" : f.severity,
      title: f.title,
      detail: f.detail,
      source: "llm" as const,
    }));
}

function sumRisk(findings: Finding[]): number {
  return Math.round(findings.filter((f) => f.severity !== "info" && f.source !== "llm").reduce((s, f) => s + Math.max(0, f.amountAtRisk ?? 0), 0));
}

function defaultHeadline(v: Verdict, findings: Finding[], learned: boolean): string {
  const top = findings.find((f) => f.severity === "critical") ?? findings.find((f) => f.severity === "warn");
  if (v === "GREEN") return learned ? "Variance covered by a learned exception — pay" : "Matches contract and history — ready to pay";
  return top ? top.title : v === "RED" ? "Hold payment" : "Needs a finance decision";
}

function templateEmail(inv: Invoice, findings: Finding[], contractRef?: string): string {
  const issues = findings
    .filter((f) => f.severity === "critical")
    .map((f, i) => `${i + 1}. ${f.title}: ${f.detail}`)
    .join("\n");
  return `Dear ${inv.vendorName} Accounts Team,

We have placed invoice ${inv.invoiceNo} dated ${fmtDate(inv.date)} (total ${rs(inv.total)}) on hold. Our review against ${contractRef ?? "our agreement"} and your billing history found:

${issues}

Please issue a credit note for the excess amount${findings.some((f) => (f.amountAtRisk ?? 0) > 0) ? ` (${inr(sumRisk(findings))})` : ""} and a corrected invoice. Payment will be released once the corrected documents are received.

Regards,
Accounts Payable
Nizam Fresh Retail Pvt Ltd`;
}
