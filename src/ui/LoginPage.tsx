import { useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

type Mode = "login" | "signup" | "otp" | "verify";

const TITLE: Record<Mode, string> = {
  login: "Log in",
  signup: "Create account",
  otp: "Email code / Magic link",
  verify: "Verify your email",
};

export function LoginPage() {
  const navigate = useNavigate();
  const { signIn, signUp, sendOtp, verifyOtp, useGuestMode, isDemoMode, isSupabaseConfigured } =
    useAuth();

  const [mode, setMode] = useState<Mode>("login");
  const [f, setF] = useState({ email: "", password: "", code: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");

  const switchMode = (m: Mode) => {
    setMode(m);
    setErrors({});
    setMsg("");
    setErrMsg("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const x: Record<string, string> = {};
    if (mode !== "verify" && !/^\S+@\S+\.\S+$/.test(f.email)) {
      x.email = "Enter a valid email address.";
    }
    if ((mode === "login" || mode === "signup") && f.password.length < 6) {
      x.password = "Use at least 6 characters for your password.";
    }
    if (mode === "verify" && !/^\d{6}$/.test(f.code.trim())) {
      x.code = "Enter the 6-digit code.";
    }
    setErrors(x);
    setMsg("");
    setErrMsg("");
    if (Object.keys(x).length) return;

    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(f.email, f.password);
        navigate("/");
      } else if (mode === "signup") {
        const res = await signUp(f.email, f.password);
        if (res.needsEmailConfirmation) {
          setMsg("Account created. Check your email to confirm, then log in.");
          setMode("login");
        } else {
          navigate("/");
        }
      } else if (mode === "otp") {
        await sendOtp(f.email);
        setMsg(`Sent a 6-digit code and magic link to ${f.email}.`);
        setMode("verify");
      } else {
        await verifyOtp(f.email, f.code);
        navigate("/");
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGuest() {
    await useGuestMode();
    navigate("/");
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-sm content-center gap-4 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-serif text-2xl font-semibold text-accent">Attendly</p>
          <p className="text-sm text-muted">Know exactly which classes you can afford to miss.</p>
        </div>
        <button type="button" className="btn !min-h-10 !px-3 text-xs" onClick={() => navigate("/")}>
          <ArrowLeft size={14} aria-hidden />
          Back
        </button>
      </div>

      <p className="text-xs text-muted">
        {isDemoMode
          ? "Demo mode is active — local stub account only."
          : isSupabaseConfigured
            ? "Sign in to sync across phone and laptop, or continue offline as a local guest."
            : "Cloud sync is not configured. Continue offline as a local guest."}
      </p>

      <form noValidate onSubmit={submit} className="card grid gap-3 p-5">
        <h1 className="text-2xl font-semibold">{TITLE[mode]}</h1>

        {mode === "verify" && (
          <p className="text-sm text-muted">Enter the 6-digit code sent to {f.email}.</p>
        )}

        {mode !== "verify" && (
          <label className="grid gap-1 text-sm font-medium">
            College email
            <input
              id="email"
              className="field"
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              aria-invalid={!!errors.email}
            />
            {errors.email && <span className="text-xs text-danger">{errors.email}</span>}
          </label>
        )}

        {(mode === "login" || mode === "signup") && (
          <label className="grid gap-1 text-sm font-medium">
            Password
            <input
              id="password"
              className="field"
              type="password"
              value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })}
              aria-invalid={!!errors.password}
            />
            {errors.password && <span className="text-xs text-danger">{errors.password}</span>}
          </label>
        )}

        {mode === "verify" && (
          <label className="grid gap-1 text-sm font-medium">
            Verification code
            <input
              id="code"
              className="field"
              type="text"
              inputMode="numeric"
              value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value })}
              aria-invalid={!!errors.code}
            />
            {errors.code && <span className="text-xs text-danger">{errors.code}</span>}
          </label>
        )}

        {errMsg && (
          <p role="alert" className="rounded-lg bg-danger-bg p-2.5 text-sm text-danger">
            {errMsg}
          </p>
        )}
        {msg && (
          <p role="status" className="rounded-lg bg-info-bg p-2.5 text-sm text-info">
            {msg}
          </p>
        )}

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy
            ? "Please wait…"
            : mode === "otp"
              ? "Send login code"
              : mode === "verify"
                ? "Verify"
                : TITLE[mode]}
        </button>

        <div className="flex flex-wrap justify-between gap-2 text-sm">
          {mode === "login" ? (
            <>
              <button
                type="button"
                className="min-h-11 cursor-pointer text-accent underline"
                onClick={() => switchMode("signup")}
              >
                Create account
              </button>
              <button
                type="button"
                className="min-h-11 cursor-pointer text-accent underline"
                onClick={() => switchMode("otp")}
              >
                Use email OTP
              </button>
            </>
          ) : (
            <button
              type="button"
              className="min-h-11 cursor-pointer text-accent underline"
              onClick={() => switchMode("login")}
            >
              Back to log in
            </button>
          )}
        </div>
      </form>

      <button type="button" className="btn" onClick={() => void handleGuest()}>
        Continue offline as guest
      </button>
    </main>
  );
}
