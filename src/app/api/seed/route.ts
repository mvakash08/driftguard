import { resetBank, seedMonth } from "@/lib/hindsight";
import { SeedRequestSchema } from "@/lib/schemas";
import { badRequest, fail, ok, readJson, safeError } from "@/lib/http";
import type { HindsightOp } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // each call retains one month (~5-15 s); fits every Vercel plan

/**
 * 6-Month Time-Travel Simulator.
 *   { reset: true }  -> deleteBank + createBank (fresh memory)
 *   { month: n }     -> retain month n: contracts (month 1), that month's invoices, past approvals
 * The UI calls month 1..6 in sequence so judges watch memory accumulate.
 */
export async function POST(req: Request) {
  const parsed = SeedRequestSchema.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) return badRequest(parsed.error);
  const { month, reset } = parsed.data;
  if (!month && !reset) return fail(400, "Provide { month: 1-6 } and/or { reset: true }");
  const ops: HindsightOp[] = [];
  try {
    if (reset) await resetBank(ops);
    const result = month ? await seedMonth(month, ops) : undefined;
    return ok({ reset: !!reset, result, ops });
  } catch (e) {
    return fail(502, `Hindsight seed failed: ${safeError(e)}`, { ops });
  }
}
