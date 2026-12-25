import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  continueAsGuest,
  restoreOfflineFirstUser,
  sendEmailOtp,
  signInWithPassword,
  signOutUser,
  signUpWithPassword,
  verifyEmailOtp,
} from "../services/authService";
import { flushPendingPushSubscription } from "../services/notificationService";
import { syncService } from "../services/syncService";
import { isDemoMode, isSupabaseConfigured } from "../lib/supabase";
import type { AuthUser } from "../types/attendance";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isDemoMode: boolean;
  isSupabaseConfigured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsEmailConfirmation: boolean }>;
  sendOtp: (email: string) => Promise<void>;
  verifyOtp: (email: string, token: string) => Promise<void>;
  useGuestMode: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    syncService.start();

    void restoreOfflineFirstUser().then((restored) => {
      if (!active) return;
      setUser(restored);
      syncService.setActiveUser(restored);
      void flushPendingPushSubscription(restored);
      setLoading(false);
    });

    const onOnline = () => {
      setUser((current) => {
        if (current) {
          void flushPendingPushSubscription(current);
        }
        return current;
      });
    };
    window.addEventListener("online", onOnline);

    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      syncService.stop();
    };
  }, []);

  const applyUser = useCallback((next: AuthUser) => {
    setUser(next);
    syncService.setActiveUser(next);
    void flushPendingPushSubscription(next);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const next = await signInWithPassword(email, password, user);
      applyUser(next);
    },
    [user, applyUser],
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      const res = await signUpWithPassword(email, password, user);
      if (res.user) {
        applyUser(res.user);
      }
      return { needsEmailConfirmation: res.needsEmailConfirmation };
    },
    [user, applyUser],
  );

  const sendOtp = useCallback(async (email: string) => {
    await sendEmailOtp(email);
  }, []);

  const verifyOtp = useCallback(
    async (email: string, token: string) => {
      const next = await verifyEmailOtp(email, token, user);
      applyUser(next);
    },
    [user, applyUser],
  );

  const useGuestMode = useCallback(async () => {
    const guest = await continueAsGuest();
    applyUser(guest);
  }, [applyUser]);

  const signOut = useCallback(async () => {
    const guest = await signOutUser();
    applyUser(guest);
  }, [applyUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isDemoMode,
        isSupabaseConfigured,
        signIn,
        signUp,
        sendOtp,
        verifyOtp,
        useGuestMode,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
