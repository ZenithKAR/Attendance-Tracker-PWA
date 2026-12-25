import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

export function LoginPage() {
  const navigate = useNavigate();
  const { signIn, signUp, sendOtp, verifyOtp, useGuestMode, isDemoMode, isSupabaseConfigured } =
    useAuth();

  const [tab, setTab] = useState<"password" | "otp">("password");
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpToken, setOtpToken] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      if (isRegister) {
        const res = await signUp(email, password);
        if (res.needsEmailConfirmation) {
          setMessage("Account created. Check your email to confirm, then sign in.");
          return;
        }
      } else {
        await signIn(email, password);
      }
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await sendOtp(email);
      setOtpSent(true);
      setMessage("Sent a login code and magic link to your email.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send login code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await verifyOtp(email, otpToken);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid OTP code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGuest() {
    await useGuestMode();
    navigate("/");
  }

  return (
    <section className="mx-auto max-w-md rounded border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Sign in</h2>
      <p className="mt-1 text-sm text-slate-600">
        {isDemoMode
          ? "Demo mode is active — local stub account only."
          : isSupabaseConfigured
            ? "Sign in to sync across phone and laptop, or continue locally as a guest."
            : "Supabase credentials are not configured. Continue offline as a local guest."}
      </p>

      <div className="mt-4 flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => {
            setTab("password");
            setError(null);
            setMessage(null);
          }}
          className={`rounded px-3 py-1 text-sm ${
            tab === "password" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          Email & Password
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("otp");
            setError(null);
            setMessage(null);
          }}
          className={`rounded px-3 py-1 text-sm ${
            tab === "otp" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          Email OTP / Magic Link
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-3 rounded bg-emerald-50 p-2 text-sm text-emerald-700">
          {message}
        </p>
      )}

      {tab === "password" ? (
        <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-sm font-medium">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {isRegister ? "Create account" : "Sign in"}
          </button>
          <button
            type="button"
            onClick={() => setIsRegister((v) => !v)}
            className="w-full text-center text-xs text-slate-600 underline"
          >
            {isRegister ? "Already have an account? Sign in" : "Need an account? Register"}
          </button>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <form onSubmit={handleSendOtp} className="space-y-3">
            <div>
              <label htmlFor="otp-email" className="block text-sm font-medium">
                Email
              </label>
              <input
                id="otp-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Send OTP code & magic link
            </button>
          </form>

          {otpSent && (
            <form onSubmit={handleVerifyOtp} className="space-y-3 border-t border-slate-200 pt-3">
              <div>
                <label htmlFor="otp-code" className="block text-sm font-medium">
                  6-digit email OTP code
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  required
                  value={otpToken}
                  onChange={(e) => setOtpToken(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-600 disabled:opacity-50"
              >
                Verify code
              </button>
            </form>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => void handleGuest()}
          className="w-full rounded border border-slate-300 px-4 py-2 text-sm text-slate-800 hover:bg-slate-100"
        >
          Continue offline as guest
        </button>
      </div>
    </section>
  );
}
