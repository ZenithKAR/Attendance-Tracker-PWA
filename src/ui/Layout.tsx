import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  AlertCircle,
  CalendarDays,
  CheckSquare,
  Cloud,
  CloudOff,
  History as HistoryIcon,
  LayoutDashboard,
  RefreshCw,
  Settings as SettingsIcon,
  WifiOff,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useAppUI } from "../hooks/useAppUI";
import { useSync } from "../hooks/useSync";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", Icon: LayoutDashboard, match: (p: string) => p === "/" || p.startsWith("/subjects") },
  { to: "/attendance", label: "Attendance", Icon: CheckSquare, match: (p: string) => p === "/attendance" || p === "/review" },
  { to: "/timetable", label: "Timetable", Icon: CalendarDays, match: (p: string) => p.startsWith("/timetable") },
  { to: "/history", label: "History", Icon: HistoryIcon, match: (p: string) => p === "/history" },
  { to: "/settings", label: "Settings", Icon: SettingsIcon, match: (p: string) => p === "/settings" },
] as const;

export function Layout() {
  const { pathname } = useLocation();
  const { user, isDemoMode, isSupabaseConfigured } = useAuth();
  const { status, pendingCount, isOnline, syncNow } = useSync();
  const { toastNote, dismissToast } = useAppUI();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const [stateLabel, StateIcon] =
    !isOnline || status === "offline"
      ? (["Offline", CloudOff] as const)
      : status === "syncing"
        ? (["Syncing", RefreshCw] as const)
        : status === "error"
          ? (["Sync error", AlertCircle] as const)
          : isDemoMode
            ? (["Demo mode", Cloud] as const)
            : user?.isGuest
              ? (["Local guest", Cloud] as const)
              : (["Synced", Cloud] as const);

  return (
    <div className="min-h-screen md:pl-56">
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-56 md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-3"
      >
        <span className="hidden px-3 py-4 font-serif text-2xl font-semibold text-accent md:block">
          Attendly
        </span>
        {NAV_ITEMS.map(({ to, label, Icon, match }) => {
          const active = match(pathname);
          return (
            <NavLink
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-[11px] no-underline md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-3 md:text-sm ${
                active ? "font-semibold text-accent md:bg-sunken" : "text-muted"
              }`}
            >
              <Icon size={20} aria-hidden />
              {label}
            </NavLink>
          );
        })}
      </nav>

      <main className="mx-auto max-w-5xl px-4 pt-3 pb-24 md:px-8 md:pb-10">
        <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted">
          <span className="font-serif text-lg font-semibold text-accent md:invisible">
            Attendly
          </span>
          <div className="flex items-center gap-3">
            {user?.isGuest && !isDemoMode && isSupabaseConfigured && (
              <NavLink to="/login" className="font-medium text-accent underline">
                Sign in to sync
              </NavLink>
            )}
            <button
              type="button"
              onClick={() => void syncNow()}
              role="status"
              title="Sync now"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted hover:text-ink"
            >
              <StateIcon
                size={14}
                className={status === "syncing" ? "animate-spin" : ""}
                aria-hidden
              />
              {stateLabel}
              {pendingCount > 0 && ` · ${pendingCount} queued`}
            </button>
          </div>
        </div>

        {!isOnline && (
          <div
            role="status"
            className="mb-4 flex items-center gap-2 rounded-lg bg-info-bg p-3 text-sm text-info"
          >
            <WifiOff size={16} aria-hidden />
            You are offline. Changes are saved here and sync when you reconnect.
          </div>
        )}

        <Outlet />
      </main>

      {toastNote && (
        <div
          role="status"
          className="sheet card fixed inset-x-4 bottom-20 z-30 flex items-center justify-between gap-3 p-3 text-sm md:right-6 md:bottom-6 md:left-auto md:w-96"
        >
          <span>{toastNote.message}</span>
          <div className="flex items-center gap-2">
            {toastNote.undo && (
              <button
                type="button"
                className="btn !min-h-9 !px-3 text-xs"
                onClick={() => {
                  const undoFn = toastNote.undo;
                  dismissToast();
                  undoFn?.();
                }}
              >
                Undo
              </button>
            )}
            <button
              type="button"
              className="btn !min-h-9 !px-2.5 text-xs"
              onClick={dismissToast}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
