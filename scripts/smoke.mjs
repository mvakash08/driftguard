// End-to-end smoke test against a running server (default http://localhost:3000).
// Resets the Hindsight bank, replays 6 months, and asserts the whole demo story.
// Usage: npm run smoke            (BASE_URL=https://your-app.vercel.app npm run smoke)
import { readFile } from "node:fs/promises";

const BASE = process.env.BASE_URL || "http://localhost:3000";
let failures = 0;
const t0 = Date.now();

async function j(path, init) {
  const r = await fetch(BASE + path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${body.error ?? ""}`);
  return body;
}
const post = (path, data) => j(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
function check(name, cond, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
  if (!cond) failures++;
}
async function analyze(invoice, mode, forceFallback = false) {
  const t = Date.now();
  const r = await post("/api/analyze", { invoice, mode, forceFallback });
  r._ms = Date.now() - t;
  return r;
}

const health = await j("/api/health");
check("health: Hindsight reachable", health.hindsight.ok, `api ${health.hindsight.version}`);
check("health: LLM keys configured", health.llm.groq && health.llm.gemini);

for (let m = 1; m <= 6; m++) {
  const r = await post("/api/seed", m === 1 ? { reset: true, month: 1 } : { month: m });
  check(`seed month ${m}`, r.ops.every((o) => o.ok), `${r.result.retained} retained`);
}

const { invoices } = await j("/api/invoices");
const inv = (id) => invoices.find((i) => i.id === id);
const fmt = (r) => `${r.verdict} in ${r._ms}ms via ${r.llm.provider}${r.recalled.length ? `, ${r.recalled.length} memories` : ""}`;

let r = await analyze(inv("apex-6"), "stateless");
check("Trap 1 stateless says valid (GREEN)", r.verdict === "GREEN", fmt(r));
r = await analyze(inv("apex-6"), "hindsight");
check("Trap 1 hindsight catches creep (RED)", r.verdict === "RED" && r.findings.some((f) => f.code === "SILENT_CREEP"), fmt(r));
check("Trap 1 creep trend recalled from memory", (r.surchargeTrend ?? []).map((p) => p.pct).join(">") === "3>3.5>3.8>4.2>5.8>7.5");
check("Trap 1 dispute email drafted", !!r.disputeEmail?.body && r.disputeEmail.to.includes("apexfreight"), `Rs ${r.amountAtRisk} at risk`);

r = await analyze(inv("tcs-6"), "stateless");
check("Trap 3 stateless says valid (GREEN)", r.verdict === "GREEN", fmt(r));
r = await analyze(inv("tcs-6"), "hindsight");
check("Trap 3 hindsight catches duplicate fee (RED)", r.verdict === "RED" && r.findings.some((f) => f.code === "DUPLICATE_FEE"), fmt(r));

r = await analyze(inv("deccan-6"), "hindsight");
check("Trap 2 before learning is YELLOW", r.verdict === "YELLOW", fmt(r));
const fb = await post("/api/feedback", {
  invoice: inv("deccan-2"),
  action: "approve_remember",
  note: "GPU market prices rose; accept up to 12% variance from Deccan Compute until Q2",
  asOf: "2026-12-17",
});
check("Approve & Remember retained exception", fb.exception?.maxVariancePct === 12 && fb.ops.some((o) => o.op === "retain" && o.ok), `${fb.exception?.appliesTo} until ${fb.exception?.validUntil}`);
r = await analyze(inv("deccan-6"), "hindsight");
check("Trap 2 after learning is GREEN", r.verdict === "GREEN" && r.appliedExceptions.length > 0, fmt(r));
r = await analyze(inv("deccan-6"), "stateless");
check("Trap 2 stateless still flags (YELLOW)", r.verdict === "YELLOW", fmt(r));

r = await analyze(inv("apex-1"), "hindsight", true);
check("Forced Gemini fallback works", r.llm.provider === "gemini", fmt(r));
check("History judged only by earlier memory (Jul invoice GREEN)", r.verdict === "GREEN", fmt(r));

const fd = new FormData();
fd.append("file", new Blob([await readFile("public/samples/apex-freight-APX-26-27-1220.pdf")], { type: "application/pdf" }), "apex.pdf");
const up = await j("/api/upload-pdf", { method: "POST", body: fd });
check("PDF upload parsed", up.invoice.vendorId === "apex-freight" && up.invoice.lineItems.length === 2, `${up.invoice.invoiceNo} Rs ${up.invoice.total}`);
r = await analyze(up.invoice, "hindsight");
check("Uploaded PDF caught by memory (RED)", r.verdict === "RED", fmt(r));

const mem = await j("/api/memory?vendorId=apex-freight&vendorName=Apex%20Freight&reflect=1");
check("Memory Inspector lists contract facts", (mem.contract?.length ?? 0) > 0, `${mem.total} memories`);
check("reflect() mental model", typeof mem.mentalModel?.reliabilityScore === "number", `${mem.mentalModel?.reliabilityScore}/100 ${mem.mentalModel?.riskLevel}`);

const bad = await fetch(BASE + "/api/analyze", { method: "POST", body: "nope" });
check("bad request returns 400", bad.status === 400);

console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED"} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(failures ? 1 : 0);
