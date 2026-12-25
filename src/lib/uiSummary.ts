import type { SubjectWithStats } from "../hooks/useStats";
import type { SubjectStats } from "../types/attendance";

export type SummaryStatus = "safe" | "risk" | "below";

export type SummaryAction =
  | { kind: "skip"; count: number }
  | { kind: "recover"; count: number }
  | { kind: "unrecoverable"; maxPct: number }
  | { kind: "nodata" };

export interface Summary {
  attended: number;
  absent: number;
  cancelled: number;
  remaining: number;
  conducted: number;
  pct: number | null;
  maxPct: number | null;
  status: SummaryStatus | null;
  termSkips: number;
  action: SummaryAction;
}

/**
 * Floor to 1 decimal place so e.g. 74.96% never displays as 75.0%.
 */
export function fmtPct(n: number | null): string {
  if (n === null) return "–";
  return `${(Math.floor(n * 10) / 10).toFixed(1)}%`;
}

/**
 * Adapt `SubjectStats` from `attendanceMath.ts` into the UI `Summary` shape.
 */
export function statsToSummary(stats: SubjectStats): Summary {
  const absent = Math.max(0, stats.conducted - stats.attended);
  const pct = stats.noData ? null : stats.currentPct;
  const maxPct = stats.totalFinal === 0 ? null : stats.maxAchievablePct;
  const termSkips = Math.max(0, stats.remaining - stats.needed);

  if (stats.noData) {
    return {
      attended: stats.attended,
      absent,
      cancelled: stats.cancelled,
      remaining: stats.remaining,
      conducted: stats.conducted,
      pct: null,
      maxPct,
      status: null,
      termSkips,
      action: { kind: "nodata" },
    };
  }

  if (stats.isSafe) {
    const count = Number.isFinite(stats.safeBunks)
      ? Math.min(stats.remaining, stats.safeBunks)
      : stats.remaining;
    return {
      attended: stats.attended,
      absent,
      cancelled: stats.cancelled,
      remaining: stats.remaining,
      conducted: stats.conducted,
      pct,
      maxPct,
      status: count > 0 ? "safe" : "risk",
      termSkips,
      action: { kind: "skip", count },
    };
  }

  if (stats.notRecoverable || stats.shortEvenIfAllAttended || stats.recoveryClasses > stats.remaining) {
    return {
      attended: stats.attended,
      absent,
      cancelled: stats.cancelled,
      remaining: stats.remaining,
      conducted: stats.conducted,
      pct,
      maxPct,
      status: "below",
      termSkips: 0,
      action: { kind: "unrecoverable", maxPct: maxPct ?? 0 },
    };
  }

  return {
    attended: stats.attended,
    absent,
    cancelled: stats.cancelled,
    remaining: stats.remaining,
    conducted: stats.conducted,
    pct,
    maxPct,
    status: "below",
    termSkips,
    action: { kind: "recover", count: stats.recoveryClasses },
  };
}

/**
 * Aggregate overall summary across all semester subjects using exact integer comparisons.
 */
export function summarizeOverall(items: SubjectWithStats[], targetPct: number): Summary {
  const target = Math.max(0, Math.min(100, Math.round(targetPct)));
  let attended = 0;
  let conducted = 0;
  let cancelled = 0;
  let remaining = 0;

  for (const { stats } of items) {
    attended += stats.attended;
    conducted += stats.conducted;
    cancelled += stats.cancelled;
    remaining += stats.remaining;
  }

  const absent = Math.max(0, conducted - attended);
  const total = conducted + remaining;
  const pct = conducted ? (attended * 100) / conducted : null;
  const maxPct = total ? ((attended + remaining) * 100) / total : null;
  const termSkips = Math.max(
    0,
    Math.min(remaining, Math.floor(((attended + remaining) * 100 - target * total) / 100)),
  );

  if (!conducted) {
    return {
      attended,
      absent,
      cancelled,
      remaining,
      conducted,
      pct: null,
      maxPct,
      status: null,
      termSkips,
      action: { kind: "nodata" },
    };
  }

  if (attended * 100 >= target * conducted) {
    const count =
      target === 0
        ? remaining
        : Math.min(remaining, Math.floor((attended * 100 - target * conducted) / target));
    return {
      attended,
      absent,
      cancelled,
      remaining,
      conducted,
      pct,
      maxPct,
      status: count > 0 ? "safe" : "risk",
      termSkips,
      action: { kind: "skip", count },
    };
  }

  const need =
    target >= 100
      ? Number.POSITIVE_INFINITY
      : Math.ceil((target * conducted - 100 * attended) / (100 - target));

  if (need <= remaining) {
    return {
      attended,
      absent,
      cancelled,
      remaining,
      conducted,
      pct,
      maxPct,
      status: "below",
      termSkips,
      action: { kind: "recover", count: need },
    };
  }

  return {
    attended,
    absent,
    cancelled,
    remaining,
    conducted,
    pct,
    maxPct,
    status: "below",
    termSkips: 0,
    action: { kind: "unrecoverable", maxPct: maxPct ?? 0 },
  };
}

export function explainSummary(s: Summary, target: number): string {
  const now = `You attended ${s.attended} of ${s.conducted} conducted classes (${fmtPct(s.pct)}).`;
  switch (s.action.kind) {
    case "nodata":
      return "No class has been conducted yet.";
    case "skip":
      return s.action.count
        ? `${now} Miss the next ${s.action.count} and you are at ${s.attended}/${s.conducted + s.action.count}, still at or above ${target}%.`
        : `${now} Missing the next class would put you below ${target}%.`;
    case "recover":
      return `${now} Attend the next ${s.action.count} in a row to reach ${s.attended + s.action.count}/${s.conducted + s.action.count}, which meets ${target}%.`;
    default:
      return `${now} Even if you attend all ${s.remaining} remaining classes, the highest you can reach is ${fmtPct(s.maxPct)}.`;
  }
}
