Every invoice was valid. The vendor was still overbilling us.
Stateless agents can't see that, because the error lives in history, not the PDF.

So I built DriftGuard, an AP agent on Hindsight memory:

→ 3 scoped recall() calls per invoice: contract, history, approved exceptions
→ Exact numbers ride in retain() metadata, so code computes the verdict, not the LLM
→ "Approve & Remember" turns a manager's note into a rule with an expiry date

Before: 7.5% fuel surcharge → GREEN.
After: 3% cap + 3.0→7.5% creep recalled → RED, ₹3,460 to recover.

Learned rule: memory needs an "as of" date, or July gets judged by November.

Code: https://github.com/mvakash08/driftguard
Thanks [@Code.in]

#AIAgents #AgentMemory #Hindsight #LLM

---

## First comment (paste after posting)

Full write-up with code snippets and the before/after traces: [ARTICLE_URL]

The memory layer is Hindsight (open source): https://github.com/vectorize-io/hindsight
