import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Ban, Check, CheckCircle2, MinusCircle, X, XCircle } from "lucide-react";
import { fmtPct, type Summary } from "../lib/uiSummary";
import type { AttendanceStatus } from "../types/attendance";

export function tone(s: Summary) {
  if (s.status === "safe") {
    return { t: "text-success", bg: "bg-success-bg", Icon: CheckCircle2, label: "Safe" };
  }
  if (s.status === "risk") {
    return { t: "text-warning", bg: "bg-warning-bg", Icon: AlertTriangle, label: "At Risk" };
  }
  if (s.status === "below") {
    return { t: "text-danger", bg: "bg-danger-bg", Icon: XCircle, label: "Below Target" };
  }
  return { t: "text-neutral", bg: "bg-neutral-bg", Icon: MinusCircle, label: "No data" };
}

export function actionText(s: Summary): string {
  if (s.action.kind === "skip") {
    return s.action.count ? `Safe to skip ${s.action.count}` : "Attend the next class";
  }
  if (s.action.kind === "recover") {
    return `Attend next ${s.action.count} to recover`;
  }
  if (s.action.kind === "unrecoverable") {
    return `Max possible ${fmtPct(s.action.maxPct)}`;
  }
  return "Not started";
}

export function Pill({ s, text }: { s: Summary; text?: string }) {
  const k = tone(s);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${k.bg} ${k.t}`}
    >
      <k.Icon size={14} aria-hidden />
      {text ?? k.label}
    </span>
  );
}

export function Ring({ s, target }: { s: Summary; target: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setV(s.pct ?? 0), 60);
    return () => clearTimeout(id);
  }, [s.pct]);
  const tick = (target / 100) * 2 * Math.PI - Math.PI / 2;
  return (
    <div
      className="relative size-40 shrink-0"
      role="img"
      aria-label={`Attendance ${fmtPct(s.pct)}, target ${target}%`}
    >
      <svg viewBox="0 0 120 120" className="size-full">
        <g transform="rotate(-90 60 60)" fill="none" strokeWidth="9">
          <circle cx="60" cy="60" r="50" stroke="var(--sunken)" />
          <circle
            cx="60"
            cy="60"
            r="50"
            stroke="currentColor"
            className={tone(s).t}
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray={`${v} 100`}
            style={{ transition: "stroke-dasharray .6s" }}
          />
        </g>
        <line
          x1={60 + 43 * Math.cos(tick)}
          y1={60 + 43 * Math.sin(tick)}
          x2={60 + 57 * Math.cos(tick)}
          y2={60 + 57 * Math.sin(tick)}
          stroke="var(--ink)"
          strokeWidth="2"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <b className="font-serif text-3xl">{fmtPct(s.pct)}</b>
        <span className="text-xs text-muted">target {target}%</span>
      </div>
    </div>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
    }
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="sheet card m-auto mb-0 w-full max-w-md p-5 text-ink backdrop:bg-black/40 sm:mb-auto"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{title}</h2>
        <button type="button" className="btn !px-3" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Empty({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-2 p-10 text-center">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="max-w-sm text-muted">{text}</p>
      {children}
    </div>
  );
}

export function Head({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-semibold">{title}</h1>
        {sub && <p className="mt-1 text-muted">{sub}</p>}
      </div>
      {children}
    </header>
  );
}

const MARK_OPTIONS: ReadonlyArray<{
  status: AttendanceStatus;
  label: string;
  Icon: typeof Check;
  activeClass: string;
}> = [
  { status: "PRESENT", label: "Present", Icon: Check, activeClass: "bg-success-bg text-success" },
  { status: "ABSENT", label: "Absent", Icon: X, activeClass: "bg-danger-bg text-danger" },
  { status: "CANCELLED", label: "Cancelled", Icon: Ban, activeClass: "bg-neutral-bg text-neutral" },
];

export function AttendanceControls({
  label,
  value,
  onPick,
  compact = false,
}: {
  label: string;
  value?: AttendanceStatus | null;
  onPick: (status: AttendanceStatus) => void;
  compact?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-3 gap-2">
      {MARK_OPTIONS.map(({ status, label: btnLabel, Icon, activeClass }) => (
        <button
          key={status}
          type="button"
          aria-pressed={value === status}
          onClick={() => onPick(status)}
          className={`btn ${compact ? "min-h-10 !px-2.5 text-xs" : "min-h-14 flex-col !gap-0.5 !px-1 text-sm"} ${
            value === status ? `${activeClass} !border-current` : ""
          }`}
        >
          <Icon size={compact ? 14 : 18} aria-hidden />
          {btnLabel}
        </button>
      ))}
    </div>
  );
}
