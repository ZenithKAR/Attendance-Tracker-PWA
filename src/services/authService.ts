import { deleteMeta, getMeta, setMeta } from "../db/schema";
import { reassignUserRecords, semesterRepo, settingsRepo } from "../db/repositories";
import { getSupabaseClient, isDemoMode, isSupabaseConfigured } from "../lib/supabase";
import { DEMO_USER_ID, GUEST_USER_ID, type AuthUser } from "../types/attendance";

const LAST_USER_ID_KEY = "last_user_id";
const LAST_USER_EMAIL_KEY = "last_user_email";

function makeDemoUser(): AuthUser {
  return {
    id: DEMO_USER_ID,
    email: "demo@local.dev",
    mode: "demo",
    isGuest: false,
  };
}

function makeGuestUser(): AuthUser {
  return {
    id: GUEST_USER_ID,
    email: null,
    mode: "guest",
    isGuest: true,
  };
}

function makeSupabaseUser(id: string, email: string | null): AuthUser {
  return {
    id,
    email,
    mode: "supabase",
    isGuest: false,
  };
}

async function persistLastUser(user: AuthUser): Promise<void> {
  if (user.mode === "supabase") {
    await setMeta(LAST_USER_ID_KEY, user.id);
    if (user.email) {
      await setMeta(LAST_USER_EMAIL_KEY, user.email);
    }
  }
}

/**
 * Restore the active user strictly from local sources first so the app NEVER
 * calls `getUser()` or blocks on the network when offline.
 */
export async function restoreOfflineFirstUser(): Promise<AuthUser> {
  if (isDemoMode) {
    const user = makeDemoUser();
    await semesterRepo.ensureDefault(user.id);
    await settingsRepo.ensure(user.id);
    return user;
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      // `getSession()` reads from localStorage and does NOT hit the network.
      const { data } = await client.auth.getSession();
      if (data.session?.user) {
        const user = makeSupabaseUser(
          data.session.user.id,
          data.session.user.email ?? null,
        );
        await persistLastUser(user);
        await semesterRepo.ensureDefault(user.id);
        await settingsRepo.ensure(user.id);
        return user;
      }
    } catch {
      // Fall through to Dexie cached user_id
    }
  }

  // Fallback to last known user stored in Dexie (supports offline reloads)
  const lastId = await getMeta(LAST_USER_ID_KEY);
  const lastEmail = await getMeta(LAST_USER_EMAIL_KEY);
  if (lastId && lastId !== GUEST_USER_ID) {
    return makeSupabaseUser(lastId, lastEmail);
  }

  // First-ever launch (or unconfigured Supabase): allow full local guest use
  const guest = makeGuestUser();
  await semesterRepo.ensureDefault(guest.id);
  await settingsRepo.ensure(guest.id);
  return guest;
}

export async function signInWithPassword(
  email: string,
  password: string,
  previousUser: AuthUser | null,
): Promise<AuthUser> {
  if (isDemoMode) return makeDemoUser();
  const client = getSupabaseClient();
  if (!client || !isSupabaseConfigured) {
    throw new Error("Supabase is not configured. Check your .env settings.");
  }
  if (!navigator.onLine) {
    throw new Error("You are offline. Reconnect to sign in.");
  }

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message || "Invalid email or password.");
  }

  const realUser = makeSupabaseUser(data.user.id, data.user.email ?? email);
  await persistLastUser(realUser);
  if (previousUser?.isGuest) {
    await reassignUserRecords(GUEST_USER_ID, realUser.id);
  }
  await semesterRepo.ensureDefault(realUser.id);
  await settingsRepo.ensure(realUser.id);
  return realUser;
}

export async function signUpWithPassword(
  email: string,
  password: string,
  previousUser: AuthUser | null,
): Promise<{ user: AuthUser | null; needsEmailConfirmation: boolean }> {
  if (isDemoMode) return { user: makeDemoUser(), needsEmailConfirmation: false };
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check your .env settings.");
  }
  if (!navigator.onLine) {
    throw new Error("You are offline. Reconnect to create an account.");
  }

  const { data, error } = await client.auth.signUp({ email, password });
  if (error) {
    throw new Error(error.message);
  }
  if (!data.session || !data.user) {
    return { user: null, needsEmailConfirmation: true };
  }

  const realUser = makeSupabaseUser(data.user.id, data.user.email ?? email);
  await persistLastUser(realUser);
  if (previousUser?.isGuest) {
    await reassignUserRecords(GUEST_USER_ID, realUser.id);
  }
  await semesterRepo.ensureDefault(realUser.id);
  await settingsRepo.ensure(realUser.id);
  return { user: realUser, needsEmailConfirmation: false };
}

/** Secondary login: send a magic link AND/OR 6-digit email OTP code. */
export async function sendEmailOtp(email: string): Promise<void> {
  if (isDemoMode) return;
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check your .env settings.");
  }
  if (!navigator.onLine) {
    throw new Error("You are offline. Reconnect to send a login code.");
  }

  const { error } = await client.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function verifyEmailOtp(
  email: string,
  token: string,
  previousUser: AuthUser | null,
): Promise<AuthUser> {
  if (isDemoMode) return makeDemoUser();
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check your .env settings.");
  }
  if (!navigator.onLine) {
    throw new Error("You are offline. Reconnect to verify the code.");
  }

  const { data, error } = await client.auth.verifyOtp({
    email,
    token: token.trim(),
    type: "email",
  });
  if (error || !data.user) {
    throw new Error(error?.message || "Invalid or expired OTP code.");
  }

  const realUser = makeSupabaseUser(data.user.id, data.user.email ?? email);
  await persistLastUser(realUser);
  if (previousUser?.isGuest) {
    await reassignUserRecords(GUEST_USER_ID, realUser.id);
  }
  await semesterRepo.ensureDefault(realUser.id);
  await settingsRepo.ensure(realUser.id);
  return realUser;
}

export async function continueAsGuest(): Promise<AuthUser> {
  const guest = makeGuestUser();
  await semesterRepo.ensureDefault(guest.id);
  await settingsRepo.ensure(guest.id);
  return guest;
}

export async function signOutUser(): Promise<AuthUser> {
  if (!isDemoMode) {
    const client = getSupabaseClient();
    if (client && (typeof navigator === "undefined" || navigator.onLine)) {
      try {
        await client.auth.signOut();
      } catch {
        // Ignore network errors during sign-out; clear local pointer regardless
      }
    }
    await deleteMeta(LAST_USER_ID_KEY);
    await deleteMeta(LAST_USER_EMAIL_KEY);
  }
  const guest = makeGuestUser();
  await semesterRepo.ensureDefault(guest.id);
  await settingsRepo.ensure(guest.id);
  return guest;
}
