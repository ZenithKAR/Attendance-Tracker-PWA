import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ThemePreference = "system" | "light" | "dark";

export interface ToastNote {
  message: string;
  undo?: () => void;
}

interface AppUIContextValue {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  displayName: string;
  setDisplayName: (name: string) => void;
  toastNote: ToastNote | null;
  toast: (message: string, undo?: () => void) => void;
  dismissToast: () => void;
}

const THEME_KEY = "attendly_theme";
const NAME_KEY = "attendly_display_name";

function readTheme(): ThemePreference {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {
    // Ignore storage access errors
  }
  return "system";
}

function readDisplayName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

const AppUIContext = createContext<AppUIContextValue | null>(null);

export function AppUIProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readTheme);
  const [displayName, setDisplayNameState] = useState<string>(readDisplayName);
  const [toastNote, setToastNote] = useState<ToastNote | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;
    const apply = () => {
      const resolved = theme !== "system" ? theme : mq.matches ? "dark" : "light";
      root.dataset.app = resolved;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
    };
  }, [theme]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const setDisplayName = useCallback((name: string) => {
    setDisplayNameState(name);
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toast = useCallback((message: string, undo?: () => void) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToastNote({ message, undo });
    timerRef.current = setTimeout(() => setToastNote(null), 5000);
  }, []);

  const dismissToast = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToastNote(null);
  }, []);

  return (
    <AppUIContext.Provider
      value={{
        theme,
        setTheme,
        displayName,
        setDisplayName,
        toastNote,
        toast,
        dismissToast,
      }}
    >
      {children}
    </AppUIContext.Provider>
  );
}

export function useAppUI(): AppUIContextValue {
  const ctx = useContext(AppUIContext);
  if (!ctx) {
    throw new Error("useAppUI must be used inside <AppUIProvider>");
  }
  return ctx;
}
