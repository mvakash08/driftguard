import { listVendorMemories, reflectVendor, BANK_ID } from "@/lib/hindsight";
import { fail, ok, safeError } from "@/lib/http";
import type { HindsightOp } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Memory Inspector feed for one vendor.
 *   GET /api/memory?vendorId=apex-freight            -> contract facts, learned exceptions, invoice history, observations
 *   GET /api/memory?vendorId=apex-freight&reflect=1  -> adds the reflect() vendor Mental Model
 *   GET /api/memory?vendorId=apex-freight&reflect=only -> just the Mental Model (UI loads lists first, model after)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const vendorId = url.searchParams.get("vendorId");
  const vendorName = url.searchParams.get("vendorName") ?? vendorId ?? "";
  if (!vendorId || !/^[a-z0-9-]{1,60}$/.test(vendorId)) return fail(400, "vendorId is required (lowercase slug)");
  const reflectParam = url.searchParams.get("reflect");
  const wantReflect = reflectParam === "1" || reflectParam === "only";
  const force = url.searchParams.get("force") === "1";
  const ops: HindsightOp[] = [];
  try {
    const [memories, mentalModel] = await Promise.all([
      reflectParam === "only" ? Promise.resolve({}) : listVendorMemories(vendorId, ops),
      wantReflect ? reflectVendor(vendorId, vendorName, ops, force).catch(() => null) : Promise.resolve(undefined),
    ]);
    return ok({ bank: BANK_ID, vendorId, ...memories, mentalModel, ops });
  } catch (e) {
    return fail(502, `Hindsight unavailable: ${safeError(e)}`, { ops });
  }
}
