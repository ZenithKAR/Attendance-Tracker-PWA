import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useSync } from "../hooks/useSync";

const NAV_ITEMS = [
  { to: "/", label: "Home", end: true },
  { to: "/review", label: "Review" },
  { to: "/timetable", label: "Timetable" },
  { to: "/subjects", label: "Subjects" },
  { to: "/settings", label: "Settings" },
];

export function Layout() {
  const { user, isDemoMode } = useAuth();
  const { status, pendingCount, isOnline, syncNow } = useSync();

  const statusLabel =
    status === "offline"
      ? "Offline"
      : status === "syncing"
        ? "Syncing..."
        : status === "error"
          ? "Sync error"
          : isDemoMode
            ? "Demo mode"
            : user?.isGuest
              ? "Local guest"
              : pendingCount > 0
                ? `${pendingCount} pending`
                : "Synced";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {!isOnline && (
        <div
          role="status"
          className="bg-amber-600 px-4 py-1.5 text-center text-xs font-medium text-white"
        >
          You are offline. Changes are saved locally and will sync automatically when online.
        </div>
      )}

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              Attendance Tracker
            </h1>
            <button
              type="button"
              onClick={() => void syncNow()}
              className="rounded-full border border-slate-300 px-2.5 py-0.5 text-xs text-slate-700 hover:bg-slate-100"
              title="Trigger sync"
            >
              {statusLabel}
            </button>
          </div>

          <nav aria-label="Main navigation" className="flex flex-wrap gap-1">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded px-2.5 py-1 text-sm ${
                    isActive
                      ? "bg-slate-900 font-medium text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
