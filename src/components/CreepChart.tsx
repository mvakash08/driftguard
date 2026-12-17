"use client";

import { useState } from "react";
import type { SurchargePoint } from "@/lib/types";
import { fmtDate } from "@/lib/format";

/**
 * Single-series bar chart of the surcharge % recalled from memory, with the contract cap
 * as a labelled reference line. One series -> no legend; selective direct labels
 * (first, current); every bar has a hover tooltip; status is shown with text, not color alone.
 */
export function CreepChart({ points, cap }: { points: SurchargePoint[]; cap: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520;
  const H = 168;
  const pad = { l: 34, r: 12, t: 18, b: 30 };
  const max = Math.max(cap * 1.4, ...points.map((p) => p.pct)) * 1.12;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const band = iw / points.length;
  const bw = Math.min(34, band * 0.56);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, Math.round(max / 2), Math.floor(max)].filter((v, i, a) => a.indexOf(v) === i);

  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Fuel surcharge by invoice: ${points.map((p) => `${p.invoiceNo} ${p.pct}%`).join(", ")}; contract cap ${cap}%`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#ffffff" strokeOpacity={t === 0 ? 0.18 : 0.06} />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#8b93a7">
              {t}%
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = pad.l + band * i + (band - bw) / 2;
          const over = p.pct > cap + 0.05;
          const fill = p.current ? "#fb7185" : over ? "#f59e0b" : "#64748b";
          const top = y(p.pct);
          const labelled = i === 0 || p.current || hover === i;
          return (
            <g key={p.invoiceNo + i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* generous hit target */}
              <rect x={pad.l + band * i} y={pad.t} width={band} height={ih} fill="transparent" />
              {/* 4px rounded data-end, square at the baseline */}
              <path
                d={`M${x},${pad.t + ih} V${top + 4} Q${x},${top} ${x + 4},${top} H${x + bw - 4} Q${x + bw},${top} ${x + bw},${top + 4} V${pad.t + ih} Z`}
                fill={fill}
                opacity={hover === null || hover === i ? 1 : 0.55}
              />
              {labelled && (
                <text x={x + bw / 2} y={top - 5} textAnchor="middle" fontSize="10" fontWeight={600} fill="#e5e7eb">
                  {p.pct.toFixed(1)}%
                </text>
              )}
              <text x={x + bw / 2} y={H - 14} textAnchor="middle" fontSize="9" fill={p.current ? "#fda4af" : "#8b93a7"}>
                {fmtDate(p.date).replace(/^\d+ /, "")}
              </text>
              {p.current && (
                <text x={x + bw / 2} y={H - 3} textAnchor="middle" fontSize="8" fill="#fda4af">
                  this invoice
                </text>
              )}
            </g>
          );
        })}
        <line x1={pad.l} x2={W - pad.r} y1={y(cap)} y2={y(cap)} stroke="#34d399" strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={pad.l + 4} y={y(cap) - 5} textAnchor="start" fontSize="9.5" fill="#6ee7b7" stroke="#0d1119" strokeWidth={3} paintOrder="stroke">
          Contract cap {cap}%
        </text>
      </svg>
      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 rounded-md border border-white/10 bg-[#111622] px-2.5 py-1.5 text-[11px] shadow-xl"
          style={{ left: `${((pad.l + band * hover + band / 2) / W) * 100}%`, top: 0 }}
        >
          <div className="font-mono text-slate-200">{points[hover].invoiceNo}</div>
          <div className="text-slate-400">
            {fmtDate(points[hover].date)} · <span className="font-semibold text-slate-100">{points[hover].pct.toFixed(1)}%</span>{" "}
            {points[hover].pct > cap + 0.05 ? <span className="text-amber-300">▲ over cap</span> : <span className="text-emerald-300">within cap</span>}
          </div>
        </div>
      )}
      <figcaption className="sr-only">
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Date</th>
              <th>Surcharge %</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.invoiceNo}>
                <td>{p.invoiceNo}</td>
                <td>{p.date}</td>
                <td>{p.pct}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}
