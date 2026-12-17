import { analyzeInvoice } from "@/lib/analyze";
import { AnalyzeRequestSchema } from "@/lib/schemas";
import { badRequest, fail, ok, readJson, safeError } from "@/lib/http";
import type { Invoice } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Runs one invoice through Stateless mode (document only) or Hindsight mode (recall + reflect + rules + LLM). */
export async function POST(req: Request) {
  const parsed = AnalyzeRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest(parsed.error);
  try {
    const result = await analyzeInvoice(parsed.data.invoice as Invoice, parsed.data.mode, { forceFallback: parsed.data.forceFallback });
    return ok(result);
  } catch (e) {
    return fail(500, `Analysis failed: ${safeError(e)}`);
  }
}
