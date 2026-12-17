# DriftGuard: 3-minute demo video script

## Title options

1. Every Invoice Was Valid. My AI Agent Still Caught ₹3,460 in Overbilling
2. Why Stateless AI Agents Miss Invoice Fraud (and How Memory Fixes It)
3. I Gave My Accounts Payable Agent Memory: Before vs After
4. Stateless LLM vs Hindsight Memory: Same Invoice, Opposite Verdict
5. Building an AI Agent That Learns From One Approval (Hindsight + Next.js)

**Setup before recording:**
- Open https://driftguard-eta.vercel.app/ at 1440×900, with a clean browser profile or cleared localStorage.
- Click **Simulate 6 Months of Invoices** once beforehand to warm the bank. You'll replay it on camera.
- Keep `public/samples/apex-freight-APX-26-27-1220.pdf` on the desktop for the drag-and-drop.
- Target pace: ~150 words/min. Each block below is about 75 words per 30 s.

---

## 0:00–0:30: Intro

**ON SCREEN:** Face cam or title card, then cut to the DriftGuard dashboard (3 panes).

**SAY:**
> Hi, I'm Akash: M. Venkata Akash. This is DriftGuard, an accounts payable agent that triages vendor invoices as green, yellow or red.
>
> Here's the problem it solves. Most AP automation looks at one invoice at a time. It checks the math, the GST, the GSTIN. But vendors don't overbill you in one invoice. They drift, a little every month. And if your agent has no memory, every one of those invoices looks perfectly valid.

---

## 0:30–1:00: The problem: an agent with no memory

**ON SCREEN:**
1. In the left **Invoice Inbox**, click **Apex Freight · `APX/26-27/1211`** (labelled *Trap 1*).
2. In the centre pane, make sure the toggle is on **Stateless LLM** ("Sees only this PDF").
3. Wait for the verdict: **GREEN**. Hover over the line items: 1 trip at ₹18,500, fuel surcharge 7.5% = ₹1,388.

**SAY:**
> This is Apex Freight's December invoice. I'm running it in stateless mode, so the LLM sees only this PDF.
>
> Verdict: green. And honestly, that's correct as far as this document goes. Line math checks out, CGST and SGST at 9% each, valid GSTIN.
>
> But the contract caps the fuel surcharge at 3%, and this bills 7.5%. The stateless agent has no idea what the contract says, or what this vendor did last month.

---

## 1:00–2:30: Live demo with Hindsight memory

### 1:00–1:20: Simulate 6 months

**ON SCREEN:**
1. Click **Replay 6 Months** in the top simulator bar. The M1 → M6 timeline fills in.
2. In the right **Memory Inspector**, click **Contract facts** (`APX-MSA-2026-01`, 3% cap), then **Activity** to show the `retain` calls with latency.

**SAY:**
> So let's give it memory. This simulator replays July to December into Hindsight: three signed contracts, then every invoice, one month at a time, through `retain`. That's the `/api/seed` route.
>
> On the right is the Memory Inspector, showing what the agent actually knows. Here's the Apex contract with the 3% cap, and the Activity tab logs every Hindsight call.

### 1:20–1:50: Trap 1, stateless vs Hindsight, plus the CreepChart

**ON SCREEN:**
1. Back on `APX/26-27/1211`, flip the toggle to **◆ Hindsight Memory**.
2. The verdict turns **RED**. Point at the **CreepChart**: bars 3.0 → 3.5 → 3.8 → 4.2 → 5.8 → 7.5% against the dashed 3% cap line.
3. Point at the findings: **SURCHARGE_CAP** and **SILENT_CREEP**, ₹3,460 to recover.
4. Click **✉ Hold & Draft Dispute Email**. The drawer opens, citing each past invoice.
5. Optional, 2 s: click **Mental model** in the Inspector (the `reflect()` reliability score).

**SAY:**
> Same invoice, now with Hindsight memory. Before judging it, the agent runs three scoped `recall` calls: contract, billing history and approved exceptions.
>
> Red. It recalled the 3% cap and five months of creep: 3.5, 3.8, 4.2, 5.8, now 7.5. The code computes ₹3,460 over-billed across those invoices, not just this one. One click and it drafts the dispute email with every invoice number.

### 1:50–2:15: Trap 2, Approve & Remember

**ON SCREEN:**
1. Open **Deccan Compute · `DCS/INV/2608-131`** (August, GPU at ₹1,65,000 = +10%, YELLOW).
2. In the note box, type: `GPU market prices rose; accept up to 12% variance from Deccan Compute until Q2`
3. Click **◆ Approve & Remember**. The Inspector jumps to **Learned exceptions**.
4. Open **`DCS/INV/2612-203`** (*Trap 2*: 2 × GPU at ₹1,64,250, +9.5%). Click **Side-by-side**: Stateless **YELLOW** vs Hindsight **GREEN**, "Learned from your earlier decision".

**SAY:**
> Now the opposite case: memory that makes the agent less noisy. In August, Deccan Compute raised GPU prices 10%. I approve it with a note: accept up to 12% until Q2. That note becomes a rule with a scope, a limit and an expiry date, stored with `retain`.
>
> December's invoice is plus 9.5%. Stateless still flags it, as it would every month. With memory it's green, and it shows me why.

### 2:15–2:30: PDF upload + Groq outage

**ON SCREEN:**
1. Tick **Simulate Groq outage** (top bar).
2. Drag `apex-freight-APX-26-27-1220.pdf` onto the inbox dropzone.
3. The parsed invoice appears (6.5% surcharge). The trace shows **Gemini** as the provider, and the verdict is **RED**.

**SAY:**
> Real PDFs work too. I'll simulate a Groq outage and drop in a new Apex invoice. `unpdf` pulls the text, and the LLM structures it, falling back to Gemini automatically. Memory flags it red straight away: 6.5% against a 3% cap.

---

## 2:30–3:00: Wrap up

**ON SCREEN:** Back to the full dashboard on Trap 1 RED, then end card with the repo URL `github.com/mvakash08/driftguard` and the live URL.

**SAY:**
> What surprised me about building on Hindsight: retrieval was the easy part. The hard part was deciding *as of when* something is true. My first version judged a July invoice against November's history and marked it red. And "until Q2" expired before it was ever used.
>
> So DriftGuard lets code make the verdict from recalled data, and the LLM only explains it. Code's on GitHub, and the app's live. Thanks for watching.

---

**Fallback if something is slow on camera:** Hindsight analysis takes roughly 4–15 s. If Groq is rate-limited, the Gemini fallback adds a few seconds. Cut the wait in editing rather than re-recording.
