import { useMemo, useState, type PointerEvent } from "react";
import { ArrowLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAppUI } from "../hooks/useAppUI";
import { useAuth } from "../hooks/useAuth";
import { usePending } from "../hooks/usePending";
import { useSemester } from "../hooks/useSemester";
import { useStats } from "../hooks/useStats";
import { explainSummary, fmtPct, statsToSummary, summarizeOverall } from "../lib/uiSummary";
import type { AttendanceLog, AttendanceStatus, ScheduledClassItem } from "../types/attendance";
import {
  AttendanceControls,
  Empty,
  Head,
  Pill,
  Ring,
  actionText,
  tone,
} from "./components";

export function HomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { displayName, toast } = useAppUI();
  const { activeSemester } = useSemester();
  const { items } = useStats();
  const { pending, markStatus } = usePending();
  const [tilt, setTilt] = useState("");

  const target = activeSemester?.target_pct ?? 75;
  const overallSummary = useMemo(() => summarizeOverall(items, target), [items, target]);

  const greetingName = useMemo(() => {
    const trimmed = displayName.trim();
    if (trimmed) return trimmed.split(/\s+/)[0];
    if (user?.email) return user.email.split("@")[0];
    return "";
  }, [displayName, user?.email]);

  const move = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setTilt(
      `perspective(900px) rotateY(${((e.clientX - r.left) / r.width - 0.5) * 3}deg) rotateX(${-((e.clientY - r.top) / r.height - 0.5) * 3}deg)`,
    );
  };

  async function handlePendingMark(item: ScheduledClassItem, status: AttendanceStatus) {
    await markStatus(item, status);
    const label = status.toLowerCase();
    toast(`${item.subject_name}: marked ${label}`);
  }

  const todayFormatted = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  if (!items.length) {
    return (
      <>
        <Head
          title={greetingName ? `Hello, ${greetingName}` : "Dashboard"}
          sub={todayFormatted}
        />
        <Empty
          title="No timetable yet"
          text="Import your timetable or add subjects to see how many classes you can miss."
        >
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/timetable")}
            >
              Add timetable
            </button>
            <button type="button" className="btn" onClick={() => navigate("/subjects")}>
              Add subjects manually
            </button>
          </div>
        </Empty>
      </>
    );
  }

  const subjectSummaries = items.map(({ subject, stats }) => ({
    subject,
    summary: statsToSummary(stats),
  }));
  const lowCount = subjectSummaries.filter((x) => x.summary.status === "below").length;

  return (
    <>
      <Head
        title={greetingName ? `Hello, ${greetingName}` : "Dashboard"}
        sub={todayFormatted}
      >
        <div className="flex flex-wrap gap-2">
          <Link to="/subjects" className="btn no-underline">
            <SlidersHorizontal size={16} aria-hidden />
            Subjects
          </Link>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/attendance")}
          >
            Mark today
          </button>
        </div>
      </Head>

      {pending.length > 0 && (
        <section aria-labelledby="pending-heading" className="mb-6">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 id="pending-heading" className="text-lg font-semibold">
              Pending Confirmations ({pending.length})
            </h2>
            <Link to="/review" className="text-sm font-medium text-accent underline">
              End-of-day review
            </Link>
          </div>
          <ul className="m-0 grid list-none gap-2 p-0">
            {pending.slice(0, 5).map((item) => (
              <li
                key={`${item.date}-${item.slot_id}-${item.subject_id}`}
                className="card flex flex-wrap items-center justify-between gap-3 border-warning/40 bg-warning-bg/35 p-3.5"
              >
                <div>
                  <p className="font-semibold">
                    {item.subject_name}{" "}
                    <span className="text-xs font-normal text-muted">
                      ({item.subject_code})
                    </span>
                  </p>
                  <p className="text-xs text-muted">
                    {item.date} · {item.start_time}–{item.end_time}
                  </p>
                </div>
                <AttendanceControls
                  label={`Mark ${item.subject_name} on ${item.date}`}
                  compact
                  onPick={(status) => void handlePendingMark(item, status)}
                />
              </li>
            ))}
          </ul>
          {pending.length > 5 && (
            <p className="mt-2 text-xs text-muted">
              Showing 5 of {pending.length} pending classes.{" "}
              <Link to="/attendance" className="text-accent underline">
                View all
              </Link>
            </p>
          )}
        </section>
      )}

      <section
        aria-label="Overall attendance"
        onPointerMove={move}
        onPointerLeave={() => setTilt("")}
        style={{ transform: tilt, transition: "transform .15s" }}
        className="card flex flex-col items-center gap-6 p-6 sm:flex-row"
      >
        <Ring s={overallSummary} target={target} />
        <div className="grid gap-2 text-center sm:text-left">
          <div>
            <Pill s={overallSummary} />
          </div>
          <p className="font-serif text-3xl font-semibold">{actionText(overallSummary)}</p>
          <p className="text-muted">
            {overallSummary.attended} attended of {overallSummary.conducted} conducted ·{" "}
            {overallSummary.remaining} remaining
          </p>
          {lowCount > 0 && (
            <p className="text-sm font-medium text-danger">
              {lowCount} {lowCount === 1 ? "subject is" : "subjects are"} below target. The
              overall figure does not cover {lowCount === 1 ? "it" : "them"}.
            </p>
          )}
        </div>
      </section>

      <div className="mt-8 mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Subjects</h2>
        <Link to="/timetable/import" className="text-sm font-medium text-accent underline">
          Import timetable
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {subjectSummaries.map(({ subject, summary }) => (
          <button
            key={subject.id}
            type="button"
            onClick={() => navigate(`/subjects/${encodeURIComponent(subject.id)}`)}
            className="card lift grid cursor-pointer content-between gap-3 p-4 text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold">{subject.name}</h3>
                <p className="text-xs text-muted">{subject.code}</p>
              </div>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <b className="font-serif text-3xl">{fmtPct(summary.pct)}</b>
              <span className="text-sm text-muted">
                {summary.attended} / {summary.conducted}
              </span>
            </div>
            <p className="text-xs text-muted">
              Target {target}% · {summary.remaining} remaining
            </p>
            <div>
              <Pill s={summary} text={actionText(summary)} />
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function Trend({
  baselineAttended,
  baselineTotal,
  baselineDate,
  logs,
  pct,
  target,
}: {
  baselineAttended: number;
  baselineTotal: number;
  baselineDate: string | null;
  logs: AttendanceLog[];
  pct: number | null;
  target: number;
}) {
  const pts = useMemo(() => {
    let a = baselineAttended;
    let c = baselineTotal;
    const series: number[] = [];
    if (c > 0) {
      series.push((a / c) * 100);
    }
    const ordered = logs
      .filter(
        (l) =>
          l.deleted_at === null &&
          l.status !== "CANCELLED" &&
          (baselineDate === null || l.date > baselineDate),
      )
      .slice()
      .sort((x, y) =>
        x.date !== y.date ? x.date.localeCompare(y.date) : x.start_time.localeCompare(y.start_time),
      );
    for (const log of ordered) {
      c += 1;
      if (log.status === "PRESENT") a += 1;
      series.push((a / c) * 100);
    }
    return series;
  }, [baselineAttended, baselineTotal, baselineDate, logs]);

  if (pts.length < 2) {
    return <p className="text-muted">The trend appears after two conducted classes.</p>;
  }

  const lo = Math.max(0, Math.floor((Math.min(...pts, target) - 5) / 10) * 10);
  const span = Math.max(10, 100 - lo);
  const y = (v: number) => 140 - ((v - lo) / span) * 125;
  const line = pts.map((v, i) => `${30 + (i / (pts.length - 1)) * 360},${y(v)}`).join(" ");

  return (
    <svg
      viewBox="0 0 400 165"
      className="w-full"
      role="img"
      aria-label={`Attendance trend, now ${fmtPct(pct)}, target ${target}%`}
    >
      {[lo, 100].map((v) => (
        <text key={v} x="0" y={y(v) + 4} fontSize="10" fill="var(--muted)">
          {v}%
        </text>
      ))}
      <line
        x1="30"
        x2="390"
        y1={y(target)}
        y2={y(target)}
        stroke="var(--muted)"
        strokeDasharray="4 4"
      />
      <text x="390" y={y(target) - 4} fontSize="10" textAnchor="end" fill="var(--muted)">
        target {target}%
      </text>
      <polyline
        points={line}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <text x="30" y="160" fontSize="10" fill="var(--muted)">
        First class
      </text>
      <text x="390" y="160" fontSize="10" textAnchor="end" fill="var(--muted)">
        Latest
      </text>
    </svg>
  );
}

export function SubjectDetailPage() {
  const { subjectId } = useParams<{ subjectId: string }>();
  const navigate = useNavigate();
  const { activeSemester } = useSemester();
  const { items, logs } = useStats();

  const target = activeSemester?.target_pct ?? 75;
  const found = items.find((item) => item.subject.id === subjectId);

  if (!found) {
    return (
      <Empty title="Subject not found" text="It may have been removed or belongs to another semester.">
        <button type="button" className="btn" onClick={() => navigate("/")}>
          Back to dashboard
        </button>
      </Empty>
    );
  }

  const { subject, stats } = found;
  const summary = statsToSummary(stats);
  const subjectLogs = logs.filter((l) => l.subject_id === subject.id);

  return (
    <>
      <button type="button" className="btn mb-3" onClick={() => navigate("/")}>
        <ArrowLeft size={16} aria-hidden />
        Dashboard
      </button>

      <Head
        title={subject.name}
        sub={`${subject.code}${
          subject.baseline_total > 0
            ? ` · Baseline ${subject.baseline_attended}/${subject.baseline_total}${
                subject.baseline_date ? ` as of ${subject.baseline_date}` : ""
              }`
            : ""
        }`}
      >
        <div className="flex items-center gap-2">
          <Pill s={summary} />
          <Link to="/subjects" className="btn no-underline">
            Edit baseline
          </Link>
        </div>
      </Head>

      <section className="card mb-3 p-5">
        <p className={`font-serif text-3xl font-semibold ${tone(summary).t}`}>
          {actionText(summary)}
        </p>
        <p className="mt-2 max-w-prose">{explainSummary(summary, target)}</p>
        {summary.status && summary.action.kind !== "unrecoverable" && (
          <p className="mt-2 text-sm text-muted">
            Over the whole term you can miss {summary.termSkips} of the {summary.remaining} remaining
            classes and still finish on target.
          </p>
        )}
      </section>

      <dl className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(["attended", "absent", "cancelled", "conducted", "remaining"] as const).map((k) => (
          <div key={k} className="card p-3">
            <dt className="text-xs text-muted capitalize">{k}</dt>
            <dd className="m-0 font-serif text-2xl">{summary[k]}</dd>
          </div>
        ))}
      </dl>

      <section className="card p-5">
        <h2 className="mb-2 text-lg font-semibold">Trend</h2>
        <Trend
          baselineAttended={subject.baseline_attended}
          baselineTotal={subject.baseline_total}
          baselineDate={subject.baseline_date}
          logs={subjectLogs}
          pct={summary.pct}
          target={target}
        />
      </section>
    </>
  );
}
