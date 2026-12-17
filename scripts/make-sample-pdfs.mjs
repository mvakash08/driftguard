// Generates realistic sample GST invoice PDFs into public/samples/ for the upload demo.
// Run: node scripts/make-sample-pdfs.mjs
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { writeFile, mkdir } from "node:fs/promises";

const BUYER = { name: "Nizam Fresh Retail Pvt Ltd", gstin: "36AAHCN5521Q1Z9", addr: "Plot 42, HITEC City Phase 2, Hyderabad, Telangana 500081" };
const fmt = (n) => "Rs. " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const samples = [
  {
    file: "apex-freight-APX-26-27-1220.pdf",
    vendor: { name: "Apex Freight & Logistics", gstin: "36AABCA4821M1Z5", addr: "Survey No. 118, Medchal Road, Kompally, Hyderabad 500014", email: "billing@apexfreight.in" },
    no: "APX/26-27/1220", date: "20/12/2026", po: "PO-NFR-LOG-2612",
    lines: [
      { d: "FTL freight Hyderabad -> Vijayawada (2 trips)", h: "996511", q: 2, r: 18500 },
      { d: "Fuel surcharge @ 6.5% on freight", h: "996511", q: 1, r: 2405 },
    ],
    tax: "intra", note: "Diesel price adjustment applied as per prevailing rates.",
  },
  {
    file: "deccan-compute-DCS-INV-2612-219.pdf",
    vendor: { name: "Deccan Compute Systems", gstin: "36AABCD9102K1Z8", addr: "4th Floor, Cyber Pearl, HITEC City, Hyderabad 500081", email: "accounts@deccancompute.co.in" },
    no: "DCS/INV/2612-219", date: "15/12/2026", po: "PO-NFR-IT-2612 (PO rate GPU workstation Rs. 1,50,000; laptop Rs. 78,000)",
    lines: [
      { d: "GPU workstation RTX-class, 64 GB RAM, 2 TB NVMe", h: "8471", q: 1, r: 172500 },
      { d: "Business laptop 14in, Intel i7, 16 GB RAM", h: "8471", q: 2, r: 78000 },
    ],
    tax: "intra", note: "Revised GPU pricing as per OEM price list Dec-2026.",
  },
  {
    file: "golconda-office-supplies-GOS-1187.pdf",
    vendor: { name: "Golconda Office Supplies", gstin: "36AAKFG3310H1Z4", addr: "12-2-417, Mehdipatnam Main Road, Hyderabad 500028", email: "sales@golcondaoffice.in" },
    no: "GOS/1187", date: "16/12/2026", po: "PO-NFR-ADM-2612",
    lines: [
      { d: "A4 copier paper 75 GSM (box of 5 reams)", h: "4802", q: 20, r: 1450 },
      { d: "Thermal POS receipt rolls 79mm (pack of 50)", h: "4811", q: 12, r: 2100 },
      { d: "One-time store signage installation", h: "998719", q: 1, r: 6500 },
    ],
    tax: "igst", note: "Thank you for your business.",
  },
];

await mkdir("public/samples", { recursive: true });
for (const s of samples) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Tax Invoice ${s.no}`);
  pdf.setAuthor(s.vendor.name);
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 800;
  const text = (t, x, yy, size = 10, f = font, color = rgb(0.1, 0.1, 0.12)) => page.drawText(t, { x, y: yy, size, font: f, color });
  const right = (t, xr, yy, size = 10, f = font) => text(t, xr - f.widthOfTextAtSize(t, size), yy, size, f);

  text(s.vendor.name, 40, y, 16, bold); right("TAX INVOICE", 555, y, 14, bold);
  y -= 16; text(s.vendor.addr, 40, y, 9);
  y -= 13; text(`GSTIN: ${s.vendor.gstin}   |   ${s.vendor.email}`, 40, y, 9);
  y -= 26;
  text(`Invoice No: ${s.no}`, 40, y, 10, bold); right(`Invoice Date: ${s.date}`, 555, y, 10, bold);
  y -= 14; text(`PO Reference: ${s.po}`, 40, y, 9);
  y -= 22; text("Bill To:", 40, y, 10, bold);
  y -= 14; text(BUYER.name, 40, y); y -= 13; text(BUYER.addr, 40, y, 9); y -= 13; text(`GSTIN: ${BUYER.gstin}   Place of supply: Telangana (36)`, 40, y, 9);

  y -= 28;
  page.drawRectangle({ x: 38, y: y - 4, width: 519, height: 18, color: rgb(0.92, 0.93, 0.96) });
  text("#", 44, y, 9, bold); text("Description", 60, y, 9, bold); text("HSN/SAC", 315, y, 9, bold); right("Qty", 400, y, 9, bold); right("Rate", 475, y, 9, bold); right("Amount", 552, y, 9, bold);
  let sub = 0;
  s.lines.forEach((l, i) => {
    y -= 20; const amt = l.q * l.r; sub += amt;
    text(String(i + 1), 44, y, 9); text(l.d, 60, y, 9); text(l.h, 315, y, 9); right(String(l.q), 400, y, 9); right(fmt(l.r), 475, y, 9); right(fmt(amt), 552, y, 9);
  });
  y -= 12; page.drawLine({ start: { x: 38, y }, end: { x: 557, y }, thickness: 0.6, color: rgb(0.6, 0.6, 0.65) });
  const rows = [["Taxable value", sub]];
  let tax = 0;
  if (s.tax === "intra") { const h = Math.round(sub * 0.09 * 100) / 100; rows.push(["CGST @ 9%", h], ["SGST @ 9%", h]); tax = 2 * h; }
  else { const g = Math.round(sub * 0.18 * 100) / 100; rows.push(["IGST @ 18%", g]); tax = g; }
  rows.push(["Invoice total", sub + tax]);
  for (const [k, v] of rows) { y -= 17; right(k, 470, y, 10, k === "Invoice total" ? bold : font); right(fmt(v), 552, y, 10, k === "Invoice total" ? bold : font); }
  y -= 30; text(`Note: ${s.note}`, 40, y, 9);
  y -= 14; text("Payment terms as per agreement. Please quote the invoice number with your remittance.", 40, y, 9);
  y -= 40; right(`For ${s.vendor.name}`, 555, y, 9, bold); y -= 30; right("Authorised Signatory", 555, y, 9);
  text("This is a computer-generated invoice. (DriftGuard demo sample — synthetic data)", 40, 40, 7, font, rgb(0.5, 0.5, 0.55));
  await writeFile(`public/samples/${s.file}`, await pdf.save());
  console.log("wrote", s.file, "total", fmt(sub + tax));
}
