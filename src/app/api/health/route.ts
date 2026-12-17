import { hindsightConfigured, hindsightPing, BANK_ID } from "@/lib/hindsight";
import { llmConfigured } from "@/lib/llm";
import { ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reports which integrations are configured — booleans only, never key values. */
export async function GET() {
  const hs = hindsightConfigured() ? await hindsightPing() : { ok: false, error: "HINDSIGHT_API_KEY missing" };
  return ok({ bank: BANK_ID, hindsight: hs, llm: llmConfigured() });
}
