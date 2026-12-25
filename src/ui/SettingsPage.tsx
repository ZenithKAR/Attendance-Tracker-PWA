import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useSemester } from "../hooks/useSemester";
import { useSettings } from "../hooks/useSettings";
import { useSync } from "../hooks/useSync";
import { getNotifyTimeOptions } from "../lib/dates";
import { isIOSNeedsInstall } from "../lib/push";

export function SettingsPage() {
  const navigate = useNavigate();
  const { user, signOut, isDemoMode } = useAuth();
  const { activeSemester, updateSemester, addHoliday, removeHoliday } = useSemester();
  const { settings, hasLocalSubscription, setNotifyTime, enableReminders, disableReminders } =
    useSettings();
  const { status, pendingCount, lastSyncedAt, lastError, syncNow } = useSync();

  const [holidayInput, setHolidayInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const notifyOptions = getNotifyTimeOptions();
  const showIOSHint = isIOSNeedsInstall();

  async function handleHolidayAdd(e: FormEvent) {
    e.preventDefault();
    if (!activeSemester || !holidayInput) return;
    await addHoliday(activeSemester, holidayInput);
    setHolidayInput("");
  }

  async function handleEnablePush() {
    setError(null);
    setMessage(null);
    try {
      const res = await enableReminders();
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not enable reminders.");
    }
  }

  async function handleDisablePush() {
    setError(null);
    setMessage(null);
    try {
      await disableReminders();
      setMessage("Reminders disabled on this device.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable reminders.");
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate("/login");
  }

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">Settings</h2>

      {error && (
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-700">
          {message}
        </p>
      )}

      {activeSemester && (
        <section className="space-y-3 rounded border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold">Semester</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs">
              Name
              <input
                type="text"
                value={activeSemester.name}
                onChange={(e) =>
                  void updateSemester(activeSemester.id, { name: e.target.value })
                }
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs">
              Target percentage (%)
              <input
                type="number"
                min={0}
                max={100}
                value={activeSemester.target_pct}
                onChange={(e) =>
                  void updateSemester(activeSemester.id, {
                    target_pct: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs">
              Start date
              <input
                type="date"
                value={activeSemester.start_date}
                onChange={(e) =>
                  void updateSemester(activeSemester.id, { start_date: e.target.value })
                }
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs">
              End date (inclusive)
              <input
                type="date"
                value={activeSemester.end_date}
                onChange={(e) =>
                  void updateSemester(activeSemester.id, { end_date: e.target.value })
                }
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h4 className="text-xs font-semibold text-slate-700">Holidays</h4>
            <form onSubmit={handleHolidayAdd} className="mt-2 flex gap-2">
              <input
                type="date"
                value={holidayInput}
                onChange={(e) => setHolidayInput(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1 text-sm"
              />
              <button
                type="submit"
                className="rounded border border-slate-300 px-3 py-1 text-xs hover:bg-slate-100"
              >
                Add holiday
              </button>
            </form>
            {activeSemester.holidays.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {activeSemester.holidays.map((date) => (
                  <li
                    key={date}
                    className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs"
                  >
                    <span>{date}</span>
                    <button
                      type="button"
                      onClick={() => void removeHoliday(activeSemester, date)}
                      className="text-red-700"
                      aria-label={`Remove holiday ${date}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <section className="space-y-3 rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">End-of-Day Reminder</h3>
        <p className="text-xs text-slate-600">
          One daily reminder between 16:00 and 17:00 in your local timezone (
          {settings?.timezone ?? "detecting..."}). Skipped on holidays and days with no classes.
        </p>

        {showIOSHint && (
          <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">
            On iPhone/iPad, Web Push works only when installed to the Home Screen (iOS 16.4+).
            Tap Share → &ldquo;Add to Home Screen&rdquo;, then reopen the app.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="notify-time" className="text-sm">
            Reminder time
          </label>
          <select
            id="notify-time"
            value={settings?.notify_time ?? "16:30"}
            onChange={(e) => void setNotifyTime(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-sm"
          >
            {notifyOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          {!hasLocalSubscription ? (
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Enable reminders
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDisablePush()}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100"
            >
              Disable reminders
            </button>
          )}
        </div>
      </section>

      <section className="space-y-2 rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Sync &amp; Account</h3>
        <dl className="space-y-1 text-xs text-slate-700">
          <div className="flex justify-between">
            <dt>Account</dt>
            <dd>
              {isDemoMode
                ? "Demo user (local only)"
                : user?.isGuest
                  ? "Local guest"
                  : user?.email ?? user?.id}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>Sync status</dt>
            <dd>{status}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Pending queue items</dt>
            <dd>{pendingCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Last synced</dt>
            <dd>{lastSyncedAt ?? "Never"}</dd>
          </div>
        </dl>
        {lastError && <p className="text-xs text-red-700">{lastError}</p>}

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={() => void syncNow()}
            className="rounded border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100"
          >
            Sync now
          </button>
          {user?.isGuest ? (
            <button
              type="button"
              onClick={() => navigate("/login")}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Sign in to sync
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50"
            >
              Sign out
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
