// Formatting helpers shared by server and client.

/** ₹1,65,000 style Indian digit grouping. */
export function inr(n: number, opts: { decimals?: boolean } = {}): string {
  const v = Number.isFinite(n) ? n : 0;
  return (
    "₹" +
    v.toLocaleString("en-IN", {
      minimumFractionDigits: opts.decimals ? 2 : 0,
      maximumFractionDigits: opts.decimals ? 2 : 0,
    })
  );
}

/** Plain "Rs 1,65,000" for text sent to memory / LLMs (avoids encoding surprises). */
export function rs(n: number): string {
  return "Rs " + Math.round(n).toLocaleString("en-IN");
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function pct(n: number, digits = 1): string {
  return `${n.toFixed(digits)}%`;
}

export const MONTH_LABELS = ["", "Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026", "Dec 2026"];

export function fmtDate(iso: string): string {
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00Z" : ""));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
