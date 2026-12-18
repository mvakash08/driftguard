# Every Invoice Was Valid. Hindsight Memory Caught the Overbilling.

*Tags: agent memory, accounts payable, LLM agents, Hindsight, TypeScript*

A freight vendor billed us a 7.5% fuel surcharge against a 3% contract cap. Each of the six invoices that got it there was arithmetically perfect, GST-correct, and would have sailed through any document-level check you can write.

That is the failure mode I built DriftGuard to catch: an accounts payable agent that judges every invoice against what it remembers about the vendor, not just what is printed on the page.

---

## What the system does

DriftGuard triages incoming vendor invoices for an Indian SMB (₹, CGST/SGST, GSTINs) into GREEN / YELLOW / RED. It is a Next.js 15 app with five API routes and a three-pane UI: an invoice inbox with PDF upload, an analysis pane, and a Memory Inspector that shows exactly what the agent recalled and why.

The pieces:

- **Memory:** [Hindsight, Vectorize's open-source agent memory engine](https://github.com/vectorize-io/hindsight), running on [Hindsight Cloud](https://hindsight.vectorize.io/). One memory bank holds contracts, invoice history and human decisions.
- **Rules engine:** plain TypeScript (`src/lib/rules.ts`). It computes the verdict from recalled data.
- **LLM:** Groq `gpt-oss-120b` first, falling back to Gemini Flash-Lite. It explains the verdict and drafts dispute emails. It does not get to decide.
- **PDF extraction:** `unpdf` for the text layer, then the LLM to structure it, then zod to validate it.

The flow for one invoice is: three parallel `recall()` calls scoped to the vendor → deterministic checks over what came back → a cached `reflect()` mental model of the vendor → an LLM pass for narrative. Every human decision ("Approve & Remember", "Hold & Dispute") goes back in through `retain()`.

[SCREENSHOT: Full dashboard: invoice inbox on the left, Trap 1 analysis in Hindsight mode in the centre showing RED, Memory Inspector open on the right]

---

## Why stateless retrieval is the wrong shape for this

The obvious first design is RAG: embed the contract, retrieve the relevant clause, hand it to the model with the invoice. I'd argue it fails on all three cases that matter in AP, and not because the retriever is bad.

1. **Surcharge creep is a trend, not a fact.** The Apex Freight contract says "fuel surcharge capped at 3% of base". The December invoice says 7.5%. RAG finds the cap and flags December. What it can't tell you is that August was 3.5%, September 3.8%, October 4.2% and November 5.8%. Those invoices were already paid, so the money to recover is spread across five months of history, not one document.
2. **Exceptions are decisions, not documents.** In August, finance approved a +10% GPU price hike from Deccan Compute with a note: *"accept up to 12% variance until Q2"*. That note never becomes a PDF in your corpus. A stateless agent flags the December +9.5% invoice as a PO-rate mismatch every single month, forever.
3. **Duplicates need event memory.** Telangana Cloud billed a ₹15,000 "Phase 2 migration" fee in November. In December, invoice `TCS/26-27/1205` bills "Data migration services – Phase 2" again under a new number. The fact you need is *this was already billed and paid*, and that lives in the timeline, not in the contract.

What you need is something closer to an employee's memory of a vendor: what was agreed, what happened, and what we decided about it. That is the gap [agent memory](https://vectorize.io/what-is-agent-memory) is meant to fill, as opposed to document retrieval.

---

## How the memory is laid out

Everything lives in one bank, `driftguard-ap-bank`. The bank has a skeptical-auditor `reflectMission` and disposition `{ skepticism: 4, literalism: 4, empathy: 2 }`. Every memory is tagged `vendor:<id>` and `kind:<contract|invoice|exception>`.

The decision that made the rest work: **structured payloads ride along in metadata.** Hindsight extracts facts from the `content` text for semantic recall, but it also returns the `metadata` you attached. So the rules engine gets exact numbers back instead of parsing prose:

```ts
// src/lib/hindsight.ts
export function invoiceItem(inv: Invoice, status: InvoiceStatus, decidedOn?: string): RetainItem {
  return {
    content: invoiceToMemoryText(inv, status),
    timestamp: `${decidedOn ?? inv.date}T10:00:00Z`,
    context: `vendor invoice processed by accounts payable (${status})`,
    document_id: `invoice-${inv.vendorId}-${inv.invoiceNo}`,
    tags: tagsFor(inv.vendorId, "invoice"),
    metadata: {
      kind: "invoice",
      vendor_id: inv.vendorId,
      invoice_no: inv.invoiceNo,
      date: inv.date,
      status,
      payload: JSON.stringify({ ...inv, scenario: undefined }),
    },
  };
}
```

Two details carry their weight here. `timestamp` is the invoice date, not "now", so Hindsight's temporal retrieval reflects business time. And `document_id` makes every write an upsert. Re-seeding six months of data, or retrying a retain that timed out, never duplicates memories. That idempotency is the only reason I'm comfortable with automatic retries on writes.

At analysis time the agent runs three scoped recalls in parallel:

```ts
// src/lib/hindsight.ts — recallVendor()
const [history, contract, exceptions] = await Promise.all([
  run("vendor billing history", query, [vt], 6000),
  run("contract terms", "contract rates caps surcharge limits payment terms GST", [vt, "kind:contract"], 1500),
  run("approved exceptions", "finance approved exception allowed variance note", [vt, "kind:exception"], 1500),
]);
```

I split them because a single broad query kept letting invoice history crowd the contract out of the token budget. Separate calls with `tagsMatch: "all_strict"` guarantee the contract and the exceptions come back, whatever else is in the bank.

---

## The LLM doesn't get the verdict

This is the opinionated part. My first version let the model decide the verdict from the recalled context. It mostly worked. It also told me, with full confidence, that a perfectly valid GSTIN was "malformed", which turned a clean invoice YELLOW.

So the rules engine decides, and only from what memory returned. If the bank is empty, the memory checks have nothing to say. Here's the creep check:

```ts
// src/lib/rules.ts — memoryChecks()
// Temporal memory: compare only against invoices dated on or before this one.
const others = pastInvoices.filter((p) => p.invoice.invoiceNo !== inv.invoiceNo && p.invoice.date <= inv.date);
// ...
if (overbilledInvoices.length >= 2) {
  findings.push({
    code: "SILENT_CREEP",
    severity: "critical",
    title: `Silent surcharge creep across ${overbilledInvoices.length} past invoices`,
    detail: `Memory shows the surcharge drifting ${sorted.map((t) => t.pct.toFixed(1) + "%").join(" -> ")}. ...`,
    source: "memory",
    amountAtRisk: round2(historicExcess),
  });
}
```

The LLM still adds value: it writes the explanation and the dispute email, citing invoice numbers and amounts. Its own findings are capped at "warn". It can push GREEN to YELLOW only with a critical issue that doesn't contradict a check the code already passed.

That temporal filter on the first line was a real bug, by the way. Re-analysing the July invoice after seeding all six months marked it RED, because it was being judged against November's surcharges. Memory without a notion of "as of when" is its own source of wrong answers.

---

## Before and after, on the same invoices

Same invoice, same LLM, same document checks. The only difference is whether recall runs.

**Trap 1: Apex Freight `APX/26-27/1211` (1 trip, ₹18,500 base, 7.5% surcharge = ₹1,388)**
- *Stateless:* GREEN. Line math, the 18% GST split and the GSTIN all check out, so nothing is flagged.
- *With Hindsight:* RED. The 3% cap comes back from the contract memory. The trend 3.0 → 3.5 → 3.8 → 4.2 → 5.8 → 7.5% comes back from history. The engine computes ₹2,627 over-billed on four already-paid invoices plus ₹833 on this one: **₹3,460 to recover.** One click drafts the dispute email citing each invoice.

[SCREENSHOT: Trap 1 in Hindsight mode: RED verdict, surcharge creep chart with the 3% cap line, findings listing SURCHARGE_CAP and SILENT_CREEP]

**Trap 2: Deccan Compute `DCS/INV/2612-203` (2 × GPU workstation at ₹1,64,250, +9.5% over the ₹1,50,000 rate card)**
- *Before the decision:* YELLOW in both modes, a rate variance against the contract.
- *Finance acts on the August invoice:* clicks **Approve & Remember** with the note *"GPU market prices rose; accept up to 12% variance from Deccan Compute until Q2"*. An LLM call turns that into a scoped rule (`appliesTo: GPU-WS-64`, `maxVariancePct: 12`, `validUntil` resolved to an Indian fiscal quarter). It's retained together with the approved invoice in one `retainBatch`.
- *After:* stateless is still YELLOW. Hindsight is **GREEN**, with "Learned from your earlier decision" and the original note shown.

[SCREENSHOT: Side-by-side view of Trap 2: stateless YELLOW on the left, Hindsight GREEN on the right with the learned-exception panel]

**Trap 3: Telangana Cloud `TCS/26-27/1205`.** Stateless: GREEN. Hindsight: RED, `DUPLICATE_FEE`, naming `TCS/26-27/1105` from November as the original billing, its date and its paid status.

---

## Lessons and limitations

1. **Resolve dates against the decision, not the document.** "Until Q2" first resolved from the August invoice date to 30 September 2026, so the learned exception had silently expired before December. The fix: pass the simulator's "as of" date through feedback, and use "the first Qn that starts *after* approval". Natural-language validity windows are where learned rules quietly go wrong.
2. **`reflect()` is too slow for the hot path, but cheap to cache.** It takes about 5–10 s per vendor. I cache the mental model per vendor, invalidate it on retain, and refresh it in the background. On Vercel that refresh runs through `after()` so it isn't killed once the response is sent. Even without it, a Hindsight-mode analysis takes roughly 4–15 s end to end: three recalls plus an LLM call, longer when a rate limit forces a fallback.
3. **Put timeouts on every memory call.** One retain stalled for 80 seconds during testing and froze the UI. Now recall gets 12 s, retain 30 s with one idempotent retry, and reflect 45 s.
4. **The dataset is synthetic.** Three vendors and six months is enough to prove the memory loop, not to claim precision or recall on real AP traffic. The checks are hand-written for surcharge, rate-card and duplicate-fee patterns. A new fraud pattern needs a new rule, or a much more trusted LLM than I'm willing to give verdict authority to.
5. **Free-tier LLMs will rate-limit you.** The fallback chain (Groq 120b → Gemini → Groq 20b → Gemini Lite) handles it with per-model cooldowns honouring `Retry-After`. If everything is down, you still get a rules-only verdict, which is the point of keeping the verdict in code.

The takeaway I didn't expect: the hard part wasn't retrieval quality. It was deciding *what the agent is allowed to remember as true*, and *as of when*. Hindsight gave me the primitives (tags, timestamps, upserts, structured reflect). The modelling choices were still mine.

The code is at [github.com/mvakash08/driftguard](https://github.com/mvakash08/driftguard), and a live instance runs at [driftguard-eta.vercel.app](https://driftguard-eta.vercel.app/). If you're running agents over anything with a history (vendors, tickets, patients, deploys), I'd like to hear where stateless retrieval has bitten you. Comments are open here on Code.in.
