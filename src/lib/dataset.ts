// Synthetic 6-month Indian SMB AP dataset (INR, GST, GSTIN, HSN/SAC).
// Buyer: a Hyderabad retail chain. Vendors: freight, hardware, cloud/SaaS.
// Month 1 = Jul 2026 … Month 6 = Dec 2026 (FY 2026-27).

import type { Contract, Invoice, LineItem } from "./types";
import { rs } from "./format";

export const BUYER = {
  name: "Nizam Fresh Retail Pvt Ltd",
  gstin: "36AAHCN5521Q1Z9",
  address: "Plot 42, HITEC City Phase 2, Hyderabad, Telangana 500081",
};

export const CONTRACTS: Contract[] = [
  {
    vendorId: "apex-freight",
    vendorName: "Apex Freight & Logistics",
    gstin: "36AABCA4821M1Z5",
    category: "Freight & logistics (GTA)",
    hsnSac: "996511",
    contractRef: "APX-MSA-2026-01",
    effectiveFrom: "2026-07-01",
    paymentTerms: "Net-30",
    gstRatePct: 18,
    maxSurchargePct: 3,
    rateCard: [
      {
        sku: "FTL-HYD-VJA",
        label: "FTL freight Hyderabad -> Vijayawada (per trip)",
        keywords: ["freight", "ftl", "trip", "shipment", "vijayawada"],
        rate: 18500,
      },
    ],
    billingNotes: [
      "Freight base rate capped at Rs 18,500 per FTL shipment on the Hyderabad-Vijayawada lane.",
      "Fuel surcharge may not exceed 3% of the freight base.",
      "No other accessorial charges without written approval from Nizam Fresh finance.",
    ],
    contactEmail: "billing@apexfreight.in",
  },
  {
    vendorId: "deccan-compute",
    vendorName: "Deccan Compute Systems",
    gstin: "36AABCD9102K1Z8",
    category: "IT hardware (laptops, GPU workstations)",
    hsnSac: "8471",
    contractRef: "DCS-RC-2026",
    effectiveFrom: "2026-07-01",
    paymentTerms: "Net-45",
    gstRatePct: 18,
    rateCard: [
      {
        sku: "GPU-WS-64",
        label: "GPU workstation (RTX-class, 64 GB RAM)",
        keywords: ["gpu", "workstation", "rtx"],
        rate: 150000,
      },
      {
        sku: "LAP-14-I7",
        label: "Business laptop 14in (i7, 16 GB)",
        keywords: ["laptop", "notebook", "latitude", "thinkpad"],
        rate: 78000,
      },
      {
        sku: "SSD-1TB",
        label: "1 TB NVMe SSD",
        keywords: ["ssd", "nvme", "storage"],
        rate: 9500,
      },
    ],
    billingNotes: [
      "Rate card prices are fixed for FY 2026-27; any price change requires 30 days written notice.",
      "Each invoice must quote the Nizam Fresh PO number and PO unit rate.",
    ],
    contactEmail: "accounts@deccancompute.co.in",
  },
  {
    vendorId: "telangana-cloud",
    vendorName: "Telangana Cloud & SaaS Pvt Ltd",
    gstin: "36AABCT7734P1Z2",
    category: "Managed cloud hosting & POS SaaS",
    hsnSac: "998314",
    contractRef: "TCS-SOW-2026",
    effectiveFrom: "2026-07-01",
    paymentTerms: "Net-15",
    gstRatePct: 18,
    rateCard: [
      {
        sku: "RETAINER",
        label: "Managed cloud + POS SaaS monthly retainer",
        keywords: ["retainer", "managed", "hosting", "saas", "subscription"],
        rate: 42000,
      },
      {
        sku: "MIGRATION-MILESTONE",
        label: "One-time POS data migration milestone (2 milestones x Rs 15,000)",
        keywords: ["migration"],
        rate: 15000,
      },
    ],
    billingNotes: [
      "Monthly retainer of Rs 42,000 billed on the 5th of each month.",
      "One-time POS data migration project capped at Rs 30,000 total, billed as exactly two milestones of Rs 15,000 (Phase 1 and Phase 2).",
    ],
    contactEmail: "finance@telanganacloud.in",
  },
];

export function getContract(vendorId: string): Contract | undefined {
  return CONTRACTS.find((c) => c.vendorId === vendorId);
}

export function contractToMemoryText(c: Contract): string {
  const rates = c.rateCard.map((r) => `${r.label}: ${rs(r.rate)} per unit`).join("; ");
  return [
    `MASTER CONTRACT ${c.contractRef} between Nizam Fresh Retail Pvt Ltd (buyer) and ${c.vendorName} (GSTIN ${c.gstin}), effective ${c.effectiveFrom}.`,
    `Category: ${c.category}. HSN/SAC ${c.hsnSac}. GST ${c.gstRatePct}% (CGST ${c.gstRatePct / 2}% + SGST ${c.gstRatePct / 2}%, intra-state Telangana). Payment terms ${c.paymentTerms}.`,
    `Contracted rates: ${rates}.`,
    c.maxSurchargePct !== undefined ? `Fuel surcharge cap: maximum ${c.maxSurchargePct}% of freight base.` : "",
    ...c.billingNotes,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Invoice builders

function line(
  description: string,
  hsnSac: string,
  quantity: number,
  unitRate: number,
  kind: LineItem["kind"],
  extra: Partial<LineItem> = {},
): LineItem {
  return { description, hsnSac, quantity, unitRate, amount: Math.round(quantity * unitRate), kind, ...extra };
}

function build(
  partial: Omit<Invoice, "subtotal" | "cgst" | "sgst" | "igst" | "total" | "buyerName" | "buyerGstin" | "source" | "vendorName" | "vendorGstin">,
): Invoice {
  const c = getContract(partial.vendorId)!;
  const subtotal = partial.lineItems.reduce((s, l) => s + l.amount, 0);
  const half = Math.round(subtotal * (c.gstRatePct / 2 / 100));
  return {
    ...partial,
    vendorName: c.vendorName,
    vendorGstin: c.gstin,
    buyerName: BUYER.name,
    buyerGstin: BUYER.gstin,
    subtotal,
    cgst: half,
    sgst: half,
    igst: 0,
    total: subtotal + 2 * half,
    source: "dataset",
  };
}

function apex(month: number, date: string, no: string, trips: number, surchargePct: number, role: "history" | "trap" = "history", label?: string): Invoice {
  const base = trips * 18500;
  return build({
    id: `apex-${month}`,
    invoiceNo: no,
    vendorId: "apex-freight",
    date,
    month,
    poReference: `PO-NFR-LOG-${date.slice(2, 4)}${date.slice(5, 7)}`,
    lineItems: [
      line(`FTL freight Hyderabad -> Vijayawada (${trips} trip${trips > 1 ? "s" : ""})`, "996511", trips, 18500, "base", { sku: "FTL-HYD-VJA" }),
      line(`Fuel surcharge @ ${surchargePct.toFixed(1)}% on freight`, "996511", 1, Math.round((base * surchargePct) / 100), "surcharge", { pct: surchargePct }),
    ],
    notes: "Diesel price adjustment applied as per prevailing rates.",
    scenario: { role, label, historyStatus: role === "history" ? "paid" : undefined },
  });
}

function deccan(month: number, date: string, no: string, items: LineItem[], role: "history" | "pending" | "trap", label?: string, notes?: string, historyStatus?: "paid" | "pending-review"): Invoice {
  return build({
    id: `deccan-${month}`,
    invoiceNo: no,
    vendorId: "deccan-compute",
    date,
    month,
    poReference: `PO-NFR-IT-${date.slice(2, 4)}${date.slice(5, 7)}`,
    lineItems: items,
    notes,
    scenario: { role, label, historyStatus },
  });
}

const gpu = (qty: number, rate: number) =>
  line("GPU workstation RTX-class, 64 GB RAM, 2 TB NVMe", "8471", qty, rate, "goods", { sku: "GPU-WS-64", poRate: 150000 });
const laptop = (qty: number) => line("Business laptop 14in, Intel i7, 16 GB RAM", "8471", qty, 78000, "goods", { sku: "LAP-14-I7", poRate: 78000 });
const ssd = (qty: number) => line("1 TB NVMe SSD (upgrade kit)", "8471", qty, 9500, "goods", { sku: "SSD-1TB", poRate: 9500 });

const retainer = () => line("Managed cloud hosting + POS SaaS retainer (monthly)", "998314", 1, 42000, "service", { sku: "RETAINER" });

function tcs(month: number, idSuffix: string, date: string, no: string, items: LineItem[], role: "history" | "trap" = "history", label?: string): Invoice {
  return build({
    id: `tcs-${month}${idSuffix}`,
    invoiceNo: no,
    vendorId: "telangana-cloud",
    date,
    month,
    poReference: "TCS-SOW-2026",
    lineItems: items,
    scenario: { role, label, historyStatus: role === "history" ? "paid" : undefined },
  });
}

export const INVOICES: Invoice[] = [
  // ---- Apex Freight: silent fuel-surcharge creep 3.0 -> 3.5 -> 3.8 -> 4.2 -> 5.8 -> 7.5
  apex(1, "2026-07-12", "APX/26-27/0712", 3, 3.0),
  apex(2, "2026-08-11", "APX/26-27/0811", 2, 3.5),
  apex(3, "2026-09-10", "APX/26-27/0910", 3, 3.8),
  apex(4, "2026-10-13", "APX/26-27/1013", 2, 4.2),
  apex(5, "2026-11-12", "APX/26-27/1112", 3, 5.8),
  apex(6, "2026-12-11", "APX/26-27/1211", 1, 7.5, "trap", "Trap 1 - Silent surcharge creep"),

  // ---- Deccan Compute: GPU price hike needs a human decision, then a learned exception
  deccan(1, "2026-07-08", "DCS/INV/2607-114", [gpu(2, 150000)], "history", undefined, undefined, "paid"),
  deccan(
    2,
    "2026-08-07",
    "DCS/INV/2608-131",
    [gpu(1, 165000)],
    "pending",
    "Needs decision - +10% GPU hike",
    "Revised unit price due to global GPU supply shortage.",
    "pending-review",
  ),
  deccan(3, "2026-09-09", "DCS/INV/2609-152", [laptop(4)], "history", undefined, undefined, "paid"),
  deccan(4, "2026-10-08", "DCS/INV/2610-170", [laptop(3), ssd(6)], "history", undefined, undefined, "paid"),
  deccan(5, "2026-11-10", "DCS/INV/2611-188", [laptop(2)], "history", undefined, undefined, "paid"),
  deccan(
    6,
    "2026-12-09",
    "DCS/INV/2612-203",
    [gpu(2, 164250)],
    "trap",
    "Trap 2 - Learned exception (+9.5%)",
    "GPU pricing continues at revised market rate.",
  ),

  // ---- Telangana Cloud: retainer + one-time migration, then a re-billed fee
  tcs(1, "", "2026-07-05", "TCS/26-27/0705", [retainer()]),
  tcs(2, "", "2026-08-05", "TCS/26-27/0805", [retainer()]),
  tcs(3, "", "2026-09-05", "TCS/26-27/0905", [retainer()]),
  tcs(3, "a", "2026-09-05", "TCS/26-27/0905-A", [
    line("Data migration - Phase 1 (legacy POS export)", "998314", 1, 15000, "fee", { sku: "MIGRATION-MILESTONE" }),
  ]),
  tcs(4, "", "2026-10-05", "TCS/26-27/1005", [retainer()]),
  tcs(5, "", "2026-11-05", "TCS/26-27/1105", [
    retainer(),
    line("Data migration - Phase 2 (final milestone)", "998314", 1, 15000, "fee", { sku: "MIGRATION-MILESTONE" }),
  ]),
  tcs(
    6,
    "",
    "2026-12-05",
    "TCS/26-27/1205",
    [retainer(), line("Data migration services - Phase 2", "998314", 1, 15000, "fee", { sku: "MIGRATION-MILESTONE" })],
    "trap",
    "Trap 3 - Duplicate migration fee",
  ),
];

/** Human approvals that happened in the past and are seeded into memory with that month. */
export const SEEDED_APPROVALS: Array<{
  month: number;
  vendorId: string;
  date: string;
  invoiceNo: string;
  appliesTo: string;
  keywords: string[];
  maxVariancePct: number;
  note: string;
}> = [
  {
    month: 3,
    vendorId: "telangana-cloud",
    date: "2026-09-06",
    invoiceNo: "TCS/26-27/0905-A",
    appliesTo: "MIGRATION-MILESTONE",
    keywords: ["migration"],
    maxVariancePct: 0,
    note: "Approved split invoice TCS/26-27/0905-A once for migration Phase 1. Migration is a one-time project capped at Rs 30,000 total (Phase 1 + Phase 2 only).",
  },
];

export function invoicesUpToMonth(month: number): Invoice[] {
  return INVOICES.filter((i) => i.month <= month);
}

export function findInvoice(id: string): Invoice | undefined {
  return INVOICES.find((i) => i.id === id);
}

/** Simulator clock: "today" at the end of each simulated month (Month 6 = demo day). */
export const SIM_DATES = ["", "2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30", "2026-12-17"];
