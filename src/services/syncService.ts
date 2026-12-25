import { db, getMeta, setMeta } from "../db/schema";
import { setWriteListener } from "../db/repositories";
import { getSupabaseClient, isDemoMode } from "../lib/supabase";
import { nowTimestamp } from "../lib/dates";
import type {
  AttendanceLog,
  AuthUser,
  Semester,
  Subject,
  SyncQueueItem,
  SyncState,
  SyncTableName,
  TimetableVersion,
  UserSettings,
} from "../types/attendance";

export const SYNC_PUSH_ORDER: readonly SyncTableName[] = [
  "user_settings",
  "semesters",
  "subjects",
  "timetable_versions",
  "attendance_logs",
] as const;

export const SYNC_CONFLICT_KEY: Record<SyncTableName, string> = {
  user_settings: "user_id",
  semesters: "id",
  subjects: "id",
  timetable_versions: "id",
  attendance_logs: "user_id,subject_id,date,slot_id",
};

const LAST_SYNCED_META_KEY = "last_synced_at";
const DEBOUNCE_MS = 2000;
const INTERVAL_MS = 60_000;
const BASE_BACKOFF_MS = 5000;
const MAX_BACKOFF_MS = 5 * 60_000;

type Listener = (state: SyncState) => void;

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|timeout|abort/i.test(
    msg,
  );
}

/**
 * Pure last-write-wins merge helper exported for unit testing.
 * Returns `true` if `remote` should overwrite `local`.
 */
export function shouldApplyRemote<T extends { updated_at: string }>(
  local: T | undefined,
  remote: T,
): boolean {
  if (!local) return true;
  return remote.updated_at > local.updated_at;
}

class SyncService {
  private activeUser: AuthUser | null = null;
  private listeners = new Set<Listener>();
  private state: SyncState = {
    status: "idle",
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
  };
  private inFlight = false;
  private started = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveFailures = 0;

  private boundOnline = () => {
    this.consecutiveFailures = 0;
    this.clearBackoff();
    void this.syncNow();
  };

  private boundOffline = () => {
    this.updateState({ status: "offline" });
  };

  private boundVisibility = () => {
    if (document.visibilityState === "visible") {
      void this.syncNow();
    }
  };

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SyncState {
    return this.state;
  }

  private updateState(patch: Partial<SyncState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  async refreshPendingCount(): Promise<number> {
    const count = await db.sync_queue.count();
    this.updateState({ pendingCount: count });
    return count;
  }

  setActiveUser(user: AuthUser | null): void {
    this.activeUser = user;
    void this.refreshPendingCount();
    if (user && user.mode === "supabase" && !user.isGuest) {
      void this.syncNow();
    } else if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.updateState({ status: "offline" });
    } else {
      this.updateState({ status: "idle", lastError: null });
    }
  }

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;

    setWriteListener(() => {
      void this.refreshPendingCount();
      this.scheduleDebouncedSync();
    });

    window.addEventListener("online", this.boundOnline);
    window.addEventListener("offline", this.boundOffline);
    document.addEventListener("visibilitychange", this.boundVisibility);

    this.intervalTimer = setInterval(() => {
      void this.syncNow();
    }, INTERVAL_MS);

    void getMeta(LAST_SYNCED_META_KEY).then((val) => {
      if (val) this.updateState({ lastSyncedAt: val });
    });
    void this.refreshPendingCount();

    if (!navigator.onLine) {
      this.updateState({ status: "offline" });
    } else {
      void this.syncNow();
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    setWriteListener(null);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.boundOnline);
      window.removeEventListener("offline", this.boundOffline);
      document.removeEventListener("visibilitychange", this.boundVisibility);
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
    this.clearBackoff();
  }

  private clearBackoff(): void {
    if (this.backoffTimer) {
      clearTimeout(this.backoffTimer);
      this.backoffTimer = null;
    }
  }

  private scheduleBackoff(): void {
    this.clearBackoff();
    this.consecutiveFailures += 1;
    const delay = Math.min(
      MAX_BACKOFF_MS,
      BASE_BACKOFF_MS * Math.pow(2, this.consecutiveFailures - 1),
    );
    this.backoffTimer = setTimeout(() => {
      void this.syncNow();
    }, delay);
  }

  scheduleDebouncedSync(): void {
    if (isDemoMode || !this.activeUser || this.activeUser.mode !== "supabase") {
      return;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow();
    }, DEBOUNCE_MS);
  }

  async syncNow(): Promise<void> {
    if (this.inFlight) return;
    await this.refreshPendingCount();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.updateState({ status: "offline" });
      return;
    }

    // Demo mode or local guest mode: no-op sync
    if (
      isDemoMode ||
      !this.activeUser ||
      this.activeUser.mode !== "supabase" ||
      this.activeUser.isGuest
    ) {
      this.updateState({ status: "idle", lastError: null });
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      this.updateState({ status: "idle", lastError: null });
      return;
    }

    this.inFlight = true;
    this.updateState({ status: "syncing", lastError: null });

    try {
      await this.pushQueued(client, this.activeUser.id);
      await this.pullAll(client, this.activeUser.id);
      const ts = nowTimestamp();
      await setMeta(LAST_SYNCED_META_KEY, ts);
      this.consecutiveFailures = 0;
      this.clearBackoff();
      const pendingCount = await db.sync_queue.count();
      this.updateState({
        status: "idle",
        pendingCount,
        lastSyncedAt: ts,
        lastError: null,
      });
    } catch (err) {
      const pendingCount = await db.sync_queue.count();
      if (isNetworkError(err)) {
        this.updateState({
          status: "offline",
          pendingCount,
          lastError: null,
        });
      } else {
        const message = err instanceof Error ? err.message : "Sync failed.";
        this.updateState({
          status: "error",
          pendingCount,
          lastError: message,
        });
      }
      this.scheduleBackoff();
    } finally {
      this.inFlight = false;
    }
  }

  private async pushQueued(
    client: NonNullable<ReturnType<typeof getSupabaseClient>>,
    userId: string,
  ): Promise<void> {
    const allItems = await db.sync_queue.orderBy("created_at").toArray();
    const userItems = allItems.filter((item) => item.payload.user_id === userId);
    if (userItems.length === 0) return;

    for (const table of SYNC_PUSH_ORDER) {
      const items = userItems.filter((i) => i.table === table);
      if (items.length === 0) continue;

      // Deduplicate by logical conflict key keeping newest payload
      const latestByKey = new Map<string, SyncQueueItem>();
      const idsToDelete: string[] = [];

      for (const item of items) {
        idsToDelete.push(item.id);
        let key = item.record_id;
        if (table === "attendance_logs") {
          const log = item.payload as AttendanceLog;
          key = `${log.user_id}|${log.subject_id}|${log.date}|${log.slot_id}`;
        }
        const prev = latestByKey.get(key);
        if (!prev || item.payload.updated_at >= prev.payload.updated_at) {
          latestByKey.set(key, item);
        }
      }

      const batch = Array.from(latestByKey.values()).map((i) => i.payload);
      const { error } = await client
        .from(table)
        .upsert(batch, { onConflict: SYNC_CONFLICT_KEY[table] });

      if (error) {
        // Increment attempt counters on failed items
        for (const item of items) {
          await db.sync_queue.update(item.id, { attempts: item.attempts + 1 });
        }
        throw new Error(`Push ${table} failed: ${error.message}`);
      }

      await db.sync_queue.bulkDelete(idsToDelete);
    }
  }

  private async pullAll(
    client: NonNullable<ReturnType<typeof getSupabaseClient>>,
    userId: string,
  ): Promise<void> {
    for (const table of SYNC_PUSH_ORDER) {
      const metaKey = `last_pulled_at:${userId}:${table}`;
      const cursor = (await getMeta(metaKey)) ?? "1970-01-01T00:00:00.000Z";

      const { data, error } = await client
        .from(table)
        .select("*")
        .eq("user_id", userId)
        .gt("updated_at", cursor)
        .order("updated_at", { ascending: true });

      if (error) {
        throw new Error(`Pull ${table} failed: ${error.message}`);
      }

      if (!data || data.length === 0) continue;

      let maxUpdated = cursor;
      await this.mergeRemoteRows(table, data);
      for (const row of data as Array<{ updated_at?: string }>) {
        if (row.updated_at && row.updated_at > maxUpdated) {
          maxUpdated = row.updated_at;
        }
      }
      await setMeta(metaKey, maxUpdated);
    }
  }

  private async mergeRemoteRows(
    table: SyncTableName,
    rows: unknown[],
  ): Promise<void> {
    switch (table) {
      case "user_settings": {
        await db.transaction("rw", db.user_settings, async () => {
          for (const remote of rows as UserSettings[]) {
            const local = await db.user_settings.get(remote.user_id);
            if (shouldApplyRemote(local, remote)) {
              await db.user_settings.put(remote);
            }
          }
        });
        break;
      }
      case "semesters": {
        await db.transaction("rw", db.semesters, async () => {
          for (const remote of rows as Semester[]) {
            const local = await db.semesters.get(remote.id);
            if (shouldApplyRemote(local, remote)) {
              await db.semesters.put(remote);
            }
          }
        });
        break;
      }
      case "subjects": {
        await db.transaction("rw", db.subjects, async () => {
          for (const remote of rows as Subject[]) {
            const local = await db.subjects.get(remote.id);
            if (shouldApplyRemote(local, remote)) {
              await db.subjects.put(remote);
            }
          }
        });
        break;
      }
      case "timetable_versions": {
        await db.transaction("rw", db.timetable_versions, async () => {
          for (const remote of rows as TimetableVersion[]) {
            const local = await db.timetable_versions.get(remote.id);
            if (shouldApplyRemote(local, remote)) {
              await db.timetable_versions.put(remote);
            }
          }
        });
        break;
      }
      case "attendance_logs": {
        await db.transaction("rw", db.attendance_logs, async () => {
          for (const remote of rows as AttendanceLog[]) {
            const localById = await db.attendance_logs.get(remote.id);
            const localByNatural =
              localById ??
              (await db.attendance_logs
                .where("[user_id+subject_id+date+slot_id]")
                .equals([
                  remote.user_id,
                  remote.subject_id,
                  remote.date,
                  remote.slot_id,
                ])
                .first());
            if (shouldApplyRemote(localByNatural, remote)) {
              if (localByNatural && localByNatural.id !== remote.id) {
                await db.attendance_logs.delete(localByNatural.id);
              }
              await db.attendance_logs.put(remote);
            }
          }
        });
        break;
      }
    }
  }
}

export const syncService = new SyncService();
