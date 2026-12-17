// LLM layer: Groq (primary) with automatic Gemini fallback.
// A provider "fails" on HTTP errors, timeouts, rate limits, unparseable JSON,
// or JSON that does not satisfy the caller's zod schema — then the next one runs.

import "server-only";
import type { z } from "zod";
import type { LlmMeta } from "./types";

interface Provider {
  name: "groq" | "gemini";
  model: string;
  call: (system: string, user: string, temperature: number, signal: AbortSignal) => Promise<string>;
}

/**
 * Resilience chain: Groq primary -> Gemini -> a second Groq model (separate rate-limit
 * bucket) -> a second Gemini model. Free tiers 429/503 under demo load; the chain means
 * the live demo keeps answering.
 */
function providers(): Provider[] {
  const groq = (model: string): Provider => ({ name: "groq", model, call: (s, u, t, sig) => callGroq(model, s, u, t, sig) });
  const gemini = (model: string): Provider => ({ name: "gemini", model, call: (s, u, t, sig) => callGemini(model, s, u, t, sig) });
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const list: Provider[] = [];
  if (hasGroq) list.push(groq(process.env.GROQ_MODEL || "openai/gpt-oss-120b"));
  if (hasGemini) list.push(gemini(process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"));
  if (hasGroq) list.push(groq(process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b"));
  if (hasGemini) list.push(gemini("gemini-flash-lite-latest"));
  const seen = new Set<string>();
  return list.filter((p) => !seen.has(p.name + p.model) && seen.add(p.name + p.model));
}

export function llmConfigured() {
  return { groq: Boolean(process.env.GROQ_API_KEY), gemini: Boolean(process.env.GEMINI_API_KEY) };
}

class ProviderError extends Error {
  constructor(message: string, readonly status?: number, readonly retryAfterS?: number) {
    super(message);
  }
}

// After a 429 we skip that model until its rate-limit window passes (shared across route handlers).
const cooldowns: Map<string, number> = ((globalThis as unknown as { __dgCooldown?: Map<string, number> }).__dgCooldown ??= new Map());

async function callGroq(model: string, system: string, user: string, temperature: number, signal: AbortSignal): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature,
      response_format: { type: "json_object" },
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const retry = Number(res.headers.get("retry-after")) || 20;
    throw new ProviderError(`Groq HTTP ${res.status}${res.status === 429 ? " (rate limited)" : ""}: ${body.slice(0, 160)}`, res.status, retry);
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new ProviderError("Groq returned an empty message");
  return content;
}

async function callGemini(model: string, system: string, user: string, temperature: number, signal: AbortSignal): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { responseMimeType: "application/json", temperature },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ProviderError(`Gemini ${model} HTTP ${res.status}: ${body.slice(0, 160)}`, res.status);
  }
  const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new ProviderError(`Gemini ${model} returned no text`);
  return text;
}

/** Tolerates ```json fences and leading prose. */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new ProviderError("response was not valid JSON");
  }
}

export interface JsonCallOptions<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
  timeoutMs?: number;
  /** Skip Groq to demonstrate (and test) the Gemini fallback path. */
  forceFallback?: boolean;
}

export class LlmUnavailableError extends Error {}

export async function generateJson<T>(opts: JsonCallOptions<T>): Promise<{ data: T; meta: LlmMeta }> {
  const chain = providers();
  if (chain.length === 0) throw new LlmUnavailableError("No LLM API keys configured (GROQ_API_KEY / GEMINI_API_KEY)");
  const failures: string[] = [];
  if (opts.forceFallback && chain[0]?.name === "groq") failures.push("Groq skipped (forced fallback demo)");

  for (const p of chain) {
    if (opts.forceFallback && p.name === "groq") continue;
    const until = cooldowns.get(p.model) ?? 0;
    if (until > Date.now()) {
      failures.push(`${p.name}/${p.model}: rate-limited, cooling down ${Math.ceil((until - Date.now()) / 1000)}s`);
      continue;
    }
    const t = Date.now();
    try {
      const raw = await p.call(opts.system, opts.user, opts.temperature ?? 0.1, AbortSignal.timeout(opts.timeoutMs ?? 15000));
      const parsed = opts.schema.safeParse(extractJson(raw));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ProviderError(`schema validation failed at ${issue?.path.join(".") || "root"}: ${issue?.message}`);
      }
      return {
        data: parsed.data,
        meta: {
          provider: p.name,
          model: p.model,
          ms: Date.now() - t,
          fallbackReason: failures.length ? failures.join(" | ") : undefined,
        },
      };
    } catch (e) {
      if (e instanceof ProviderError && e.status === 429) cooldowns.set(p.model, Date.now() + Math.min(60, e.retryAfterS ?? 20) * 1000);
      const msg = e instanceof Error ? (e.name === "TimeoutError" ? "timed out" : e.message) : String(e);
      failures.push(`${p.name}/${p.model}: ${msg.slice(0, 200)}`);
    }
  }
  throw new LlmUnavailableError(`All LLM providers failed — ${failures.join(" | ")}`);
}
