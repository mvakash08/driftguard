import { recallContract, retainException, retainInvoiceDecision } from "@/lib/hindsight";
import { exceptionFromNote } from "@/lib/extract";
import { FeedbackRequestSchema } from "@/lib/schemas";
import { badRequest, fail, ok, readJson, safeError } from "@/lib/http";
import type { HindsightOp, Invoice } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Human-in-the-loop learning.
 *  approve          -> retain the invoice as approved/paid
 *  approve_remember -> parse the manager's note into a rule, retain it as a learned exception, retain the invoice
 *  hold             -> retain the invoice as held & disputed (future duplicates / creep get caught against it)
 */
export async function POST(req: Request) {
  const parsed = FeedbackRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  const { action, note, forceFallback, asOf } = parsed.data;
  const invoice = parsed.data.invoice as Invoice;
  const ops: HindsightOp[] = [];
  // Decision date = the simulator clock sent by the UI (never earlier than the invoice itself).
  const today = asOf ?? new Date().toISOString().slice(0, 10);
  const decidedOn = today < invoice.date ? invoice.date : today;

  try {
    if (action === "approve_remember") {
      if (!note?.trim()) return fail(400, "A one-line note is required for Approve & Remember");
      // The contract terms come from memory too.
      const contract = await recallContract(invoice.vendorId, ops).catch(() => undefined);
      const { exception, meta } = await exceptionFromNote(invoice, note.trim(), contract, decidedOn, forceFallback);
      // One retainBatch: the learned exception + the invoice marked approved.
      await retainException(exception, invoice.vendorName, ops, invoice);
      return ok({ action, exception, llm: meta, ops });
    }
    await retainInvoiceDecision(invoice, action === "hold" ? "held and disputed" : "paid", ops, decidedOn);
    return ok({ action, ops });
  } catch (e) {
    return fail(502, `Could not write to Hindsight: ${safeError(e)}`, { ops });
  }
}
