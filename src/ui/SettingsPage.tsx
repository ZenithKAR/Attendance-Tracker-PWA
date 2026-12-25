import { useState, type FormEvent } from "react";
import { Bell, LogOut, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppUI, type ThemePreference } from "../hooks/useAppUI";
import { useAuth } from "../hooks/useAuth";
import { useSemester } from "../hooks/useSemester";
import { useSettings } from "../hooks/useSettings";
import { useSync } from "../hooks/useSync";
import { getNotifyTimeOptions } from "../lib/dates";
import { isIOSNeedsInstall } from "../lib/push";
import { Head, Sheet } from "./components";

export function SettingsPage() {
  const navigate = useNavigate();
  const { user, signOut, isDemoMode } = useAuth();
  const { theme, setTheme, displayName, setDisplayName, toast } = useAppUI();
  const { activeSemester, updateSemester, addHoliday, removeHoliday } = useSemester();
  const { settings, hasLocalSubscription, setNotifyTime, enableReminders, disableReminders } =
    useSettings();
  const { status, pendingCount, lastSyncedAt, lastError, syncNow } = useSync();

  const [holidayInput, setHolidayInput] = useState("");
  const [askPush, setAskPush] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const notifyOptions = getNotifyTimeOptions();
  const showIOSHint = isIOSNeedsInstall();
  const row = "grid gap-1 text-sm font-medium";

  async function handleHolidayAdd(e: FormEvent) {
    e.preventDefault();
    if (!activeSemester || !holidayInput) return;
    await addHoliday(activeSemester, holidayInput);
    toast(`Added holiday ${holidayInput}`);
    setHolidayInput("");
  }

  async function confirmEnablePush() {
    setAskPush(false);
    setError(null);
    try {
      const res = await enableReminders();
      toast(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not enable reminders.");
    }
  }

  async function handleDisablePush() {
    setError(null);
    try {
      await disableReminders();
      toast("Reminders disabled on this device");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable reminders.");
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate("/login");
  }

  const accountLabel = isDemoMode
    ? "Demo user (local only)"
    : user?.isGuest
      ? "Local guest"
      : user?.email ?? user?.id ?? "Unknown";

  return (
    <>
      <Head title="Settings" />

      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-danger-bg p-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card grid content-start gap-3 p-5">
          <h2 className="text-lg font-semibold">Profile and target</h2>
          <label className={row}>
            Display name
            <input
              className="field"
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>
          <label className={row}>
            Account
            <input className="field" value={accountLabel} readOnly />
          </label>

          {activeSemester && (
            <>
              <label className={row}>
                Semester name
                <input
                  className="field"
                  value={activeSemester.name}
                  onChange={(e) =>
                    void updateSemester(activeSemester.id, { name: e.target.value })
                  }
                />
              </label>
              <label className={row}>
                Target attendance: {activeSemester.target_pct}%
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={activeSemester.target_pct}
                  onChange={(e) =>
                    void updateSemester(activeSemester.id, {
                      target_pct: Number(e.target.value),
                    })
                  }
                  className="min-h-11 accent-(--accent)"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={row}>
                  Start date
                  <input
                    className="field"
                    type="date"
                    value={activeSemester.start_date}
                    onChange={(e) =>
                      void updateSemester(activeSemester.id, { start_date: e.target.value })
                    }
                  />
                </label>
                <label className={row}>
                  End date
                  <input
                    className="field"
                    type="date"
                    value={activeSemester.end_date}
                    onChange={(e) =>
                      void updateSemester(activeSemester.id, { end_date: e.target.value })
                    }
                  />
                </label>
              </div>
            </>
          )}
        </section>

        <section className="card grid content-start gap-3 p-5">
          <h2 className="text-lg font-semibold">Reminders and appearance</h2>
          <p className="text-xs text-muted">
            One daily reminder between 16:00 and 17:00 in your timezone (
            {settings?.timezone ?? "detecting…"}). Skipped on holidays and days with no classes.
          </p>

          {showIOSHint && (
            <p className="rounded-lg bg-warning-bg p-2.5 text-xs text-warning">
              On iPhone/iPad, Web Push works only when installed to the Home Screen (iOS 16.4+). Tap
              Share → &ldquo;Add to Home Screen&rdquo;, then reopen the app.
            </p>
          )}

          <label className={row}>
            Daily reminder time (16:00–17:00)
            <select
              className="field"
              value={settings?.notify_time ?? "16:30"}
              onChange={(e) =>
                void setNotifyTime(e.target.value).then(() =>
                  toast(`Reminder time set to ${e.target.value}`),
                )
              }
            >
              {notifyOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="btn"
            aria-pressed={hasLocalSubscription}
            onClick={() => (hasLocalSubscription ? void handleDisablePush() : setAskPush(true))}
          >
            <Bell size={16} aria-hidden />
            {hasLocalSubscription ? "Turn reminders off" : "Turn reminders on"}
          </button>

          <div role="group" aria-label="Theme" className="grid grid-cols-3 gap-2">
            {(["system", "light", "dark"] as ThemePreference[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn capitalize ${theme === t ? "btn-primary" : ""}`}
                aria-pressed={theme === t}
                onClick={() => setTheme(t)}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => navigate("/timetable")}>
              Timetable
            </button>
            <button type="button" className="btn" onClick={() => navigate("/subjects")}>
              Subjects
            </button>
          </div>
        </section>

        {activeSemester && (
          <section className="card grid content-start gap-3 p-5">
            <h2 className="text-lg font-semibold">Semester holidays</h2>
            <p className="text-xs text-muted">
              Holidays are excluded from remaining class counts, pending items, and reminders.
            </p>
            <form onSubmit={handleHolidayAdd} className="flex gap-2">
              <input
                type="date"
                aria-label="Holiday date"
                value={holidayInput}
                onChange={(e) => setHolidayInput(e.target.value)}
                className="field"
              />
              <button type="submit" className="btn shrink-0">
                Add holiday
              </button>
            </form>
            {activeSemester.holidays.length > 0 && (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {activeSemester.holidays.map((date) => (
                  <li
                    key={date}
                    className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1 text-xs font-medium"
                  >
                    <span>{date}</span>
                    <button
                      type="button"
                      onClick={() =>
                        void removeHoliday(activeSemester, date).then(() =>
                          toast(`Removed holiday ${date}`),
                        )
                      }
                      className="cursor-pointer text-danger"
                      aria-label={`Remove holiday ${date}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="card grid content-start gap-3 p-5">
          <h2 className="text-lg font-semibold">Sync and account</h2>
          <dl className="m-0 grid gap-1.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Sync status</dt>
              <dd className="m-0 font-medium capitalize">{status}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Queued items</dt>
              <dd className="m-0 font-medium">{pendingCount}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Last synced</dt>
              <dd className="m-0 font-medium">
                {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : "Never"}
              </dd>
            </div>
          </dl>
          {lastError && <p className="text-xs text-danger">{lastError}</p>}

          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" className="btn" onClick={() => void syncNow()}>
              <RefreshCw size={16} aria-hidden />
              Sync now
            </button>
            {user?.isGuest ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/login")}
              >
                Sign in to sync
              </button>
            ) : (
              <button type="button" className="btn text-danger" onClick={() => void handleSignOut()}>
                <LogOut size={16} aria-hidden />
                Log out
              </button>
            )}
          </div>
        </section>
      </div>

      {askPush && (
        <Sheet title="Before your browser asks" onClose={() => setAskPush(false)}>
          <p className="text-sm text-muted">
            Attendly sends one daily reminder between 16:00 and 17:00 on days you have scheduled
            classes, so you can confirm attendance in one tap.
          </p>
          <button
            type="button"
            className="btn btn-primary mt-4 w-full"
            onClick={() => void confirmEnablePush()}
          >
            Continue
          </button>
        </Sheet>
      )}
    </>
  );
}
