// Browser-side API calls. Every call returns parsed JSON or throws an Error with the server's message.
import type { AnalysisMode, AnalysisResult, HindsightOp, Invoice, LearnedException, LlmMeta, MemoryFact, MentalModel } from "./types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("Network error — is the server running?");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Platform errors (Vercel body limit / function timeout) arrive without our JSON body.
    const platform = res.status === 413 ? "File too large for upload (max 4 MB)" : res.status === 504 ? "Server timed out — please retry" : undefined;
    throw Object.assign(new Error(body.error ?? platform ?? `HTTP ${res.status}`), { ops: body.ops as HindsightOp[] | undefined });
  }
  return body as T;
}
const post = <T,>(url: string, data: unknown) =>
  call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

export interface Health {
  bank: string;
  hindsight: { ok: boolean; version?: string; error?: string };
  llm: { groq: boolean; gemini: boolean };
}
export interface SeedResponse {
  reset: boolean;
  result?: { month: number; retained: number; contracts: number; invoices: string[]; approvals: number };
  ops: HindsightOp[];
}
export interface MemoryResponse {
  bank: string;
  vendorId: string;
  contract?: MemoryFact[];
  exceptions?: MemoryFact[];
  invoices?: MemoryFact[];
  observations?: MemoryFact[];
  total?: number;
  mentalModel?: MentalModel | null;
  ops: HindsightOp[];
}
export interface FeedbackResponse {
  action: "approve" | "approve_remember" | "hold";
  exception?: LearnedException;
  llm?: LlmMeta;
  ops: HindsightOp[];
}
export interface UploadResponse {
  invoice: Invoice;
  knownVendor: boolean;
  pages: number;
  chars: number;
  llm: LlmMeta;
}

export const api = {
  health: () => call<Health>("/api/health"),
  seed: (body: { month?: number; reset?: boolean }) => post<SeedResponse>("/api/seed", body),
  analyze: (invoice: Invoice, mode: AnalysisMode, forceFallback: boolean) =>
    post<AnalysisResult>("/api/analyze", { invoice, mode, forceFallback }),
  feedback: (invoice: Invoice, action: FeedbackResponse["action"], note: string | undefined, asOf: string, forceFallback: boolean) =>
    post<FeedbackResponse>("/api/feedback", { invoice, action, note, asOf, forceFallback }),
  memory: (vendorId: string, vendorName: string, reflect: "none" | "only", force = false) =>
    call<MemoryResponse>(
      `/api/memory?vendorId=${encodeURIComponent(vendorId)}&vendorName=${encodeURIComponent(vendorName)}` +
        (reflect === "only" ? "&reflect=only" : "") +
        (force ? "&force=1" : ""),
    ),
  upload: (file: File, forceFallback: boolean) => {
    const fd = new FormData();
    fd.append("file", file);
    if (forceFallback) fd.append("forceFallback", "true");
    return call<UploadResponse>("/api/upload-pdf", { method: "POST", body: fd });
  },
};
