import { invoiceFromText, pdfToText } from "@/lib/extract";
import { fail, ok, safeError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel rejects request bodies over 4.5 MB before the function runs, so enforce 4 MB here.
const MAX_BYTES = 4 * 1024 * 1024;

/** Real PDF upload: server-side text extraction (unpdf) -> LLM structured extraction (Groq, Gemini fallback) -> Invoice JSON. */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "Send multipart/form-data with a 'file' field");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail(400, "Missing 'file' field");
  if (file.size === 0) return fail(400, "The uploaded file is empty");
  if (file.size > MAX_BYTES) return fail(413, "PDF is larger than 4 MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return fail(415, "That file is not a PDF");

  let text: string;
  let pages: number;
  try {
    ({ text, pages } = await pdfToText(bytes));
  } catch (e) {
    return fail(422, `Could not read the PDF: ${safeError(e)}`);
  }
  if (text.replace(/\s/g, "").length < 40) {
    return fail(422, "No selectable text found in this PDF (scanned image?). Please upload a text-based invoice PDF.");
  }
  try {
    const forceFallback = form.get("forceFallback") === "true";
    const { invoice, meta, knownVendor } = await invoiceFromText(text, forceFallback);
    return ok({ invoice, knownVendor, pages, chars: text.length, llm: meta });
  } catch (e) {
    return fail(502, `Could not extract invoice fields: ${safeError(e)}`);
  }
}
