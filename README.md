# DriftGuard: the Accounts Payable agent that remembers

> **HackWithHyderabad 4.0 · AI Agents That Learn Using Hindsight**
>
> Amazon lost $19M to padded vendor invoices. Google & Facebook lost $120M to a fake hardware supplier. Neither loss came from bad math. AP systems simply have **no memory**.

DriftGuard is an autonomous Accounts Payable (AP) triage agent for Indian SMBs. It stores every vendor contract, every invoice and every human decision in **[Hindsight](https://hindsight.vectorize.io/)**. Using that memory it catches problems that a stateless invoice scanner cannot see:

| Problem | Stateless LLM (one PDF, no memory) | DriftGuard (Hindsight memory) |
|---|---|---|
| **Silent surcharge creep**: fuel surcharge drifts 3.0% → 7.5% over 6 months against a 3% cap | ✅ "Valid: math & GST correct" | 🔴 **HOLD**: cites the contract cap, charts the 6-month creep, computes ₹3,460 to recover, drafts the dispute email |
| **Learned exception**: GPU price is +9.5% after finance approved "up to 12%" in a past invoice | 🟡 Flags the PO-rate mismatch every single time | 🟢 **PASS**: recalls the manager's approval note and applies it |
| **Duplicate one-time fee**: November's ₹15,000 migration milestone re-billed on a new invoice number | ✅ "Valid" | 🔴 **HOLD**: names the original invoice, date and status |

Every finance decision (**Approve & Remember**, **Hold & Dispute**, **Approve & Pay**) is written back to Hindsight, so the agent gets better with every interaction.

---

## 60-second demo

1. **Simulate 6 Months of Invoices**: the time-travel simulator `retain()`s 3 signed contracts plus Jul → Dec 2026 invoices into Hindsight Cloud, one month at a time. The timeline scrubber (M1 → M6) shows memory filling up, and the Memory Inspector updates live.
2. **Trap 1 (Apex Freight)** in **Stateless** mode shows *GREEN — invoice passes all validation checks*. Flip the toggle to **◆ Hindsight Memory**: three `recall()` calls bring back the 3% cap and a 3.0 → 3.5 → 3.8 → 4.2 → 5.8 → 7.5% trend, and the verdict is **RED**. Click **Hold & Draft Dispute Email** to get an evidence-backed email.
3. Open **Deccan Compute's August invoice** (+10% GPU hike, YELLOW). Type *"GPU market prices rose; accept up to 12% variance from Deccan Compute until Q2"* and click **Approve & Remember**. `retain()` stores it as a learned exception, and the Inspector jumps to *Learned exceptions*.
4. Re-run **Trap 2** (+9.5% GPU): it passes **GREEN** and shows *"Learned from your earlier decision"*. Use **⇆ Side-by-side** to see both modes at once.
5. **Trap 3 (Telangana Cloud)**: the duplicate ₹15,000 migration fee is caught from memory.
6. Drop a **real PDF** in the left pane (samples are in [`public/samples/`](public/samples)). Tick **Simulate Groq outage** to see the automatic Gemini fallback.

The same steps are built into the app as a clickable guide (click the DriftGuard logo).

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["Next.js App Router UI (3 panes)"]
    Inbox["Invoice Inbox<br/>+ PDF upload"]
    Analysis["Analysis Pane<br/>Stateless ⇄ Hindsight toggle<br/>verdict · creep chart · dispute email"]
    Inspector["Memory Inspector<br/>contract · exceptions · reflect() model · activity"]
    Sim["6-Month Time-Travel Simulator"]
  end

  subgraph API["API routes (Node runtime)"]
    seed["/api/seed"]
    analyze["/api/analyze"]
    feedback["/api/feedback"]
    memory["/api/memory"]
    upload["/api/upload-pdf"]
  end

  subgraph Core["src/lib"]
    hs["hindsight.ts<br/>retain · recall · reflect · listMemories"]
    rules["rules.ts<br/>deterministic checks"]
    llm["llm.ts<br/>Groq → Gemini → Groq-20b → Gemini-lite"]
    extract["extract.ts<br/>unpdf + LLM extraction"]
  end

  Sim --> seed --> hs
  Analysis --> analyze --> hs & rules & llm
  Analysis -- Approve & Remember / Hold --> feedback --> hs & llm
  Inspector --> memory --> hs
  Inbox --> upload --> extract --> llm
  hs <--> HC[("Hindsight Cloud<br/>bank: driftguard-ap-bank")]
  llm <--> G["Groq gpt-oss-120b"] & GM["Gemini 3.5 Flash-Lite"]
```

### Hindsight-mode analysis, step by step

1. **`recall()` × 3 in parallel**, all scoped with tags `vendor:<id>`:
   - vendor billing history (`budget: "mid"`, 6k tokens)
   - contract terms (`tags: [vendor, kind:contract]`, `tagsMatch: "all_strict"`)
   - finance-approved exceptions (`tags: [vendor, kind:exception]`)
2. Each retained item carries its structured JSON in `metadata.payload`, and Hindsight returns that metadata with every recalled fact. The **rules engine** ([`rules.ts`](src/lib/rules.ts)) therefore works only from what memory returned: an empty bank means the memory checks have nothing to go on. The checks are:
   - surcharge % vs the contract cap, plus the multi-month creep and how much was over-billed historically
   - unit price vs the contract rate card, honouring learned exceptions (scope, max variance %, validity date)
   - duplicate one-time fees across invoice numbers
   - invoice-number reuse
3. The **vendor Mental Model** from `reflect()` (reliability score, quirks, active exceptions) is added to the prompt. Reflect takes about 10s, so it is cached per vendor and invalidated whenever new memories are retained for that vendor. The simulator warms the cache after seeding.
4. The **LLM** (Groq, falling back to Gemini) gets the invoice, the recalled facts, the mental model and the rules findings. It writes the explanation and the **dispute email**. Guardrails: the rules verdict is authoritative, LLM notes are capped at "warn", and the LLM cannot contradict checks the code already verified (e.g. a hallucinated "malformed GSTIN").

Stateless mode runs the same document checks (arithmetic, GST slab and CGST/SGST vs IGST split, GSTIN format, PO rate printed on the invoice) and the same LLM. It just gets **no memory**.

---

## How Hindsight memory is used

One bank, `driftguard-ap-bank`, is configured with a skeptical AP-controller `reflectMission`, a finance-specific `retainMission` / `observationsMission`, and disposition `{ skepticism: 4, literalism: 4, empathy: 2 }`.

| Memory | When it is written | Hindsight call | Tags | Used by |
|---|---|---|---|---|
| **World facts: signed contracts** (rate card, 3% surcharge cap, GST, Net-30) | Simulator Month 1 | `retainBatch` (`document_id: contract-<vendor>`) | `vendor:x`, `kind:contract` | rate/cap checks, dispute emails |
| **Temporal invoice history** (date, line items, unit rates, surcharge %, GSTIN, status) | Each simulator month, and every human decision | `retainBatch` with `timestamp` = invoice/decision date | `vendor:x`, `kind:invoice` | creep trend, duplicate detection |
| **Experiences: human-approved exceptions** | **Approve & Remember** | `retainBatch` (exception + approved invoice, one call) | `vendor:x`, `kind:exception` | auto-passing future invoices |
| **Observations** | Hindsight consolidation, automatic after retain | (built-in) | inherited | Memory Inspector → History |
| **Vendor Mental Model** | Inspector / after seeding / in the background during analysis | `reflect(..., { responseSchema })` | `vendor:x` | prompt context, Inspector |
| **Policy overrides** | Retaining a newer contract | `retain` (newer `effectiveFrom`) | `vendor:x`, `kind:contract` | newest contract wins in the rules engine |

Other design choices:
- **Idempotent writes**: every retain carries a `document_id`, so re-seeding or retrying upserts instead of duplicating memories. That is also why the server can safely retry a failed retain once.
- **Time budgets** on every memory call (recall 12s, retain 30s, reflect 45s), so a slow call never freezes the UI.
- **Live transparency**: every Hindsight call (op, detail, latency) is returned to the UI and listed under **Memory Inspector → Activity**.

SDK: `@vectorize-io/hindsight-client@1.3.2`. Methods used: `createBank`, `deleteBank`, `retainBatch`, `recall`, `reflect`, `listMemories`, `getVersion`.

---

## Synthetic Indian SMB dataset (₹, GST)

**Buyer:** Nizam Fresh Retail Pvt Ltd, HITEC City, Hyderabad (GSTIN `36AAHCN5521Q1Z9`). The 6 months run from Jul to Dec 2026 (FY 2026-27). All supplies are intra-state Telangana, so GST is CGST 9% + SGST 9%.

| Vendor | GSTIN | HSN/SAC | 6-month pattern | Month-6 trap |
|---|---|---|---|---|
| Apex Freight & Logistics | `36AABCA4821M1Z5` | 996511 | ₹18,500/trip, cap 3%; surcharge creeps 3.0 → 3.5 → 3.8 → 4.2 → 5.8% | 7.5% surcharge (₹1,388) → **RED** |
| Deccan Compute Systems | `36AABCD9102K1Z8` | 8471 | GPU workstation ₹1,50,000; Aug invoice +10% awaiting decision | +9.5% → **YELLOW** until finance teaches it, then **GREEN** |
| Telangana Cloud & SaaS Pvt Ltd | `36AABCT7734P1Z2` | 998314 | ₹42,000 retainer on the 5th; migration capped at 2 × ₹15,000; split invoice approved once in Sep | Phase-2 fee re-billed → **RED** |

All names, GSTINs and figures are synthetic. See [`src/lib/dataset.ts`](src/lib/dataset.ts).

---

## API

| Route | Purpose |
|---|---|
| `GET /api/health` | Shows which integrations are configured (booleans only, never key values) |
| `POST /api/seed` `{ reset?: true, month?: 1-6 }` | Time-travel simulator |
| `POST /api/analyze` `{ invoice, mode: "stateless"\|"hindsight", forceFallback? }` | Verdict, findings, recalled memories, creep trend, dispute email, LLM + Hindsight trace |
| `POST /api/feedback` `{ invoice, action: "approve"\|"approve_remember"\|"hold", note?, asOf? }` | Human-in-the-loop learning |
| `GET /api/memory?vendorId=…[&reflect=1\|only]` | Memory Inspector feed (+ reflect() mental model) |
| `POST /api/upload-pdf` (multipart `file`) | PDF → text (unpdf) → structured invoice JSON (Groq/Gemini, zod-validated) |
| `GET /api/invoices` | The synthetic dataset |

Quick test:
```bash
curl -s localhost:3000/api/health
curl -s -X POST localhost:3000/api/seed -H 'Content-Type: application/json' -d '{"reset":true,"month":1}'
curl -s -X POST localhost:3000/api/upload-pdf -F "file=@public/samples/apex-freight-APX-26-27-1220.pdf"
```

---

## Running locally

```bash
npm install
cp .env.example .env.local   # then fill in the three keys
npm run dev                  # http://localhost:3000
```

| Variable | Required | Default |
|---|---|---|
| `HINDSIGHT_API_KEY` | ✅ | — (Hindsight Cloud, promo `MEMHACK1218`) |
| `GROQ_API_KEY` | ✅* | — |
| `GEMINI_API_KEY` | ✅* | — |
| `HINDSIGHT_BASE_URL` | | `https://api.hindsight.vectorize.io` |
| `HINDSIGHT_BANK_ID` | | `driftguard-ap-bank` |
| `GROQ_MODEL` / `GROQ_FALLBACK_MODEL` | | `openai/gpt-oss-120b` / `openai/gpt-oss-20b` |
| `GEMINI_MODEL` | | `gemini-3.5-flash-lite` |

\*At least one LLM key is needed. If every LLM is unavailable, DriftGuard still returns rules-only verdicts.

Secrets stay server-side: `.env*` is git-ignored, keys are only read in `server-only` modules, and error messages are scrubbed of anything that looks like a key.

**Deploy to Vercel:** import the GitHub repo, add the env vars above, and deploy. Long-running routes set `maxDuration` (seeding ≤ 120s).

Regenerate the sample PDFs with `node scripts/make-sample-pdfs.mjs`.

---

## Resilience & edge cases

- **LLM fallback chain**: Groq `gpt-oss-120b` → Gemini `3.5-flash-lite` → Groq `gpt-oss-20b` (a separate rate-limit bucket) → Gemini `flash-lite-latest`. Each step is triggered by an HTTP error, a 429 (the model then cools down for its `Retry-After`), a timeout, invalid JSON, or JSON that fails the **zod** schema. If all of them fail, you get rules-only verdicts. A **Simulate Groq outage** toggle demonstrates the fallback live.
- **PDF upload**: rejects non-PDFs (magic-byte check), files over 8 MB, and scanned PDFs with no text layer, each with a clear message. Unknown vendors get their own memory scope and come back YELLOW, *"no contract in memory"*.
- **Validation**: zod on every request body. Indian number formats ("1,65,000") are normalised. Learned exceptions have scope, max variance and validity date ("until Q2" is resolved to Indian fiscal quarters from the decision date).

---

## Band AI Desktop workflow

The hackathon requires [Band AI Desktop](https://www.band.ai). DriftGuard was built with this workflow:

1. Create a Band AI workspace room, e.g. **"DriftGuard build"**.
2. Log each build milestone in the room:
   - Phase 1: Hindsight + Groq/Gemini plumbing verified
   - Phase 2: dataset + 5 API routes, curl-tested
   - Phase 3: 3-pane dashboard
   - Phase 4: deploy
3. Paste the curl/API test results and the demo verdicts (Stateless vs Hindsight per trap) into the room as the running test log.
4. Capture 2–3 screenshots of the room for this README and the demo video. Save them in `docs/band-ai/` and link them below.

<!-- Add Band AI Desktop screenshots here:
![Band AI room](docs/band-ai/room.png)
-->

---

## Project structure

```
src/
  app/
    page.tsx                 # 3-pane AP triage dashboard
    api/{seed,analyze,feedback,memory,upload-pdf,health,invoices}/route.ts
  lib/
    hindsight.ts             # Hindsight client wrapper (retain, recall, reflect, list) + mental-model cache
    llm.ts                   # Groq primary + Gemini fallback, zod-validated JSON
    rules.ts                 # document checks + memory-powered checks
    analyze.ts               # Stateless vs Hindsight agent
    extract.ts               # PDF text → invoice JSON; approval note → exception rule
    dataset.ts               # 6-month INR/GST dataset + 3 demo traps
    schemas.ts, types.ts, format.ts, http.ts, api-client.ts
  components/
    Dashboard.tsx, InvoiceInbox.tsx, AnalysisPane.tsx, MemoryInspector.tsx,
    SimulatorBar.tsx, CreepChart.tsx, DemoGuide.tsx, ui.tsx
public/samples/              # sample GST invoice PDFs for the upload demo
scripts/make-sample-pdfs.mjs
```

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 · `@vectorize-io/hindsight-client` · Groq · Gemini · unpdf · zod.
