"use client";

import { MONTH_LABELS } from "@/lib/format";
import { cx, Spinner } from "./ui";

export interface SeedProgress {
  month: number;
  target: number;
  message: string;
}

/** 6-Month Time-Travel Simulator: one-click seeding plus a Month 1 -> Month 6 scrubber. */
export function SimulatorBar({
  simMonth,
  progress,
  onSimulateAll,
  onTravel,
}: {
  simMonth: number;
  progress: SeedProgress | null;
  onSimulateAll: () => void;
  onTravel: (month: number) => void;
}) {
  const busy = progress !== null;
  return (
    <div className="flex items-center gap-4">
      <button
        onClick={onSimulateAll}
        disabled={busy}
        className={cx(
          "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition",
          "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-900/40 hover:brightness-110",
          "disabled:cursor-wait disabled:opacity-70",
        )}
      >
        {busy ? <Spinner /> : <span aria-hidden>⏱</span>}
        {busy ? `Retaining Month ${progress.month}/${progress.target}…` : simMonth === 0 ? "Simulate 6 Months of Invoices" : "Replay 6 Months"}
      </button>

      <div className="flex items-center" role="group" aria-label="Time-travel timeline">
        {[1, 2, 3, 4, 5, 6].map((m) => {
          const done = m <= simMonth;
          const active = progress?.month === m;
          return (
            <div key={m} className="flex items-center">
              {m > 1 && <div className={cx("h-0.5 w-5 transition-colors duration-500", m <= simMonth ? "bg-violet-400" : "bg-white/10")} />}
              <button
                onClick={() => onTravel(m)}
                disabled={busy}
                title={done ? `Memory contains Month ${m}. Click to replay memory up to ${MONTH_LABELS[m]}` : `Retain invoices up to ${MONTH_LABELS[m]}`}
                className={cx(
                  "group relative flex flex-col items-center rounded-md px-1.5 py-0.5 transition disabled:cursor-wait",
                  m === simMonth && "bg-violet-500/10",
                )}
              >
                <span
                  className={cx(
                    "flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ring-1 transition-all duration-500",
                    done ? "bg-violet-500 text-white ring-violet-300/60" : "bg-white/5 text-slate-400 ring-white/15 group-hover:ring-violet-300/50",
                    active && "pulse-in bg-fuchsia-500",
                  )}
                >
                  {active ? <Spinner className="h-3 w-3" /> : `M${m}`}
                </span>
                <span className={cx("mt-0.5 text-[9px]", done ? "text-violet-200" : "text-slate-500")}>{MONTH_LABELS[m].slice(0, 3)}</span>
              </button>
            </div>
          );
        })}
      </div>
      {progress && <span className="hidden text-xs text-slate-400 xl:inline">{progress.message}</span>}
    </div>
  );
}
