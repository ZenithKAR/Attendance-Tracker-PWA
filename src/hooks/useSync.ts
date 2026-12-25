import { useEffect, useState } from "react";
import { syncService } from "../services/syncService";
import type { SyncState } from "../types/attendance";

export function useSync(): SyncState & {
  isOnline: boolean;
  syncNow: () => Promise<void>;
} {
  const [state, setState] = useState<SyncState>(() => syncService.getState());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const unsubscribe = syncService.subscribe(setState);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return {
    ...state,
    status: !isOnline ? "offline" : state.status,
    isOnline,
    syncNow: () => syncService.syncNow(),
  };
}
