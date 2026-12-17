// Small helpers for consistent JSON route responses.
import "server-only";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export function ok<T>(data: T, init?: number) {
  return NextResponse.json(data, { status: init ?? 200 });
}

export function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

export function badRequest(err: ZodError) {
  const issue = err.issues[0];
  return fail(400, `Invalid request: ${issue?.path.join(".") || "body"} — ${issue?.message}`);
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/** Never leak secrets in error text. */
export function safeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/(gsk_|AIza|Bearer\s+)[A-Za-z0-9_\-.]+/g, "$1***").slice(0, 400);
}
