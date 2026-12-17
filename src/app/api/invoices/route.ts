import { CONTRACTS, INVOICES } from "@/lib/dataset";
import { ok } from "@/lib/http";

export const dynamic = "force-static";

/** The synthetic 6-month dataset (handy for curl tests and API consumers). */
export function GET() {
  return ok({ invoices: INVOICES, vendors: CONTRACTS.map(({ vendorId, vendorName, gstin, category }) => ({ vendorId, vendorName, gstin, category })) });
}
