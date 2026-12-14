"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  DEFAULT_AFTER_LOGIN,
  loginUrl,
  safeNextPath,
  UNAVAILABLE,
  fail,
  getCurrentUser,
  ok,
  type ActionResult,
} from "../../auth";
import { trackSignupCompleted } from "../../analytics/funnel";
import {
  forgotPasswordSchema,
  loginSchema,
  resendConfirmationSchema,
  readInput,
  resetPasswordSchema,
  signupSchema,
} from "./schemas";
import {
  authClient,
  authErrorResult,
  isSignupClosed,
  changeErrorResult,
  noAnswer,
  parseInput,
  protect,
  runAuth,
  skipIfSignedIn,
  statelessAuthClient,
} from "./shared";

/*
 * Auth Server Actions (M0-BE-20). Every one of them:
 *   1. parses its input with the shared Zod schema (a blank or malformed email never reaches Arcjet),
 *   2. is rate-limited by `protectAuth` BEFORE any Supabase call (all but `signOut`, which is never refused),
 *   3. returns one `ActionResult` (codes and message keys only, no text, no echoed input),
 *   4. redirects on success where the user should move on (login, reset, sign out).
 * `input` is a `FormData` or a plain object. With `useActionState`, wrap it:
 * `(_prev, formData) => login(formData)`.
 *
 * Email links are built by Supabase on the Site URL (never on the caller's host) and land on
 * `/auth/confirm` with a `token_hash` (see `app/(app)/auth/confirm/route.ts`).
 */

/** Sign in with email and password. Success redirects to a safe `next` (default `/app`). */
export async function login(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(loginSchema, readInput(input));
  if (!parsed.ok) return parsed.result;
  const { email, password } = parsed.data;
  const destination = parsed.data.next ?? DEFAULT_AFTER_LOGIN;

  const refused = await protect("login", email);
  if (refused) return refused;
  await skipIfSignedIn(destination);

  const { supabase, guard } = await authClient();
  const outcome = await runAuth(guard, () => supabase.auth.signInWithPassword({ email, password }));
  if (outcome.status !== "done") return fail("unavailable");
  if (outcome.value.error) return authErrorResult(outcome.value.error);
  redirect(destination);
}

/**
 * Create an account. The answer is the same whether or not the address is already registered
 * (Supabase hides it), so the form can never be used to find out who has an account.
 * `ok({ status: "confirmation_sent" })` means "check your email"; a project with email
 * confirmation switched off signs the user in at once, and that redirects.
 */
export async function signup(
  input: unknown,
): Promise<ActionResult<{ status: "confirmation_sent" }>> {
  const parsed = parseInput(signupSchema, readInput(input));
  if (!parsed.ok) return parsed.result;
  const { email, password, fullName, locale } = parsed.data;
  const destination = parsed.data.next ?? DEFAULT_AFTER_LOGIN;
  // What the user asked for, kept only if it is a safe same-site path; "" (nothing stored) if not.
  const safeNext = safeNextPath(readInput(input).next, "");

  const refused = await protect("signup", email);
  if (refused) return refused;
  await skipIfSignedIn(destination);

  // Cookie-free: the response's headers must not differ for an existing address (QA S3).
  const { supabase, guard } = statelessAuthClient();
  const outcome = await runAuth(guard, () =>
    supabase.auth.signUp({
      email,
      password,
      // Read by the `profiles` trigger. No `emailRedirectTo`: the link uses the Site URL.
      options: {
        data: {
          ...(fullName && { full_name: fullName }),
          locale: locale ?? "en",
          // For the confirmation email's `&next={{ .Data.next }}`: only a safe same-site path.
          ...(safeNext && { next: safeNext }),
        },
      },
    }),
  );
  if (outcome.status !== "done") return noAnswer(guard);
  const { error } = outcome.value;
  // An address that already has a confirmed account must look exactly like a new one (QA S2):
  // the same `ok`, nothing else in the response, so the form can't tell who has an account.
  if (error && ACCOUNT_EXISTS.has(String((error as { code?: unknown }).code))) {
    return ok({ status: "confirmation_sent" as const });
  }
  // The switch is enforced by Auth's hook, so no user was created. Same answer for every address.
  if (error && isSignupClosed(error)) return fail("signup_closed");
  if (error) return changeErrorResult(guard, error);
  const { user, session } = outcome.value.data;
  // Only a new account: the response and its headers stay the same either way.
  if (user && isNewAccount(user)) {
    trackSignupCompleted({ userId: user.id, locale: locale ?? "en" });
  }
  if (session) {
    // Only when the project has email confirmation switched off: sign in by writing the session
    // into the cookies through the normal client, then move on.
    const { supabase: cookieClient, guard: cookieGuard } = await authClient();
    await runAuth(cookieGuard, () =>
      cookieClient.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }),
    );
    redirect(destination);
  }
  return ok({ status: "confirmation_sent" as const });
}

/**
 * Whether this sign-up created the account. For an address that already has one, Auth answers with
 * a stand-in user that has no identity (confirmed), or with the old user and a new confirmation
 * email (not yet confirmed). That second email can't come within a minute of the first (Auth's
 * resend interval), so a larger gap since creation means a repeat.
 */
function isNewAccount(user: {
  identities?: unknown[];
  created_at?: string;
  confirmation_sent_at?: string;
}): boolean {
  if (!user.identities?.length) return false;
  if (!user.confirmation_sent_at) return true; // email confirmation is off
  const gap = Date.parse(user.confirmation_sent_at) - Date.parse(user.created_at ?? "");
  return gap < REPEAT_AFTER_MS;
}
const REPEAT_AFTER_MS = 30_000;

/** GoTrue's codes for "this address is already registered" (the name changed between versions). */
const ACCOUNT_EXISTS = new Set(["user_already_exists", "email_exists"]);

/**
 * Send a password-reset email. The answer does not say whether the address has an account:
 * only a rate limit, an outage or an unknown outcome is reported, anything else looks like success.
 */
export async function requestPasswordReset(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(forgotPasswordSchema, readInput(input));
  if (!parsed.ok) return parsed.result;
  const { email } = parsed.data;

  const refused = await protect("passwordReset", email);
  if (refused) return refused;
  await skipIfSignedIn(DEFAULT_AFTER_LOGIN);

  // Cookie-free, as signup: a known and an unknown address get the same headers (QA S3).
  const { supabase, guard } = statelessAuthClient();
  const outcome = await runAuth(guard, () => supabase.auth.resetPasswordForEmail(email));
  if (outcome.status !== "done") return noAnswer(guard);
  if (outcome.value.error) {
    const result = changeErrorResult(guard, outcome.value.error);
    if (["rate_limited", "unavailable", "outcome_unknown"].includes(result.error.code))
      return result;
  }
  return ok();
}

/**
 * Send the confirmation email again. Like sign-up and the reset request, the answer, the headers
 * and the cookies are the same for an unknown address, an unconfirmed one and a confirmed one
 * (cookie-free client; only a rate limit or an outage is reported), so it can't be used to find
 * out who has an account. Needs no session: the person has not confirmed yet.
 */
export async function resendConfirmation(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(resendConfirmationSchema, readInput(input));
  if (!parsed.ok) return parsed.result;
  const { email } = parsed.data;

  const refused = await protect("resendConfirmation", email);
  if (refused) return refused;
  await skipIfSignedIn(DEFAULT_AFTER_LOGIN);

  const { supabase, guard } = statelessAuthClient();
  const outcome = await runAuth(guard, () => supabase.auth.resend({ type: "signup", email }));
  if (outcome.status !== "done") return noAnswer(guard);
  if (outcome.value.error) {
    const result = changeErrorResult(guard, outcome.value.error);
    if (["rate_limited", "unavailable", "outcome_unknown"].includes(result.error.code))
      return result;
  }
  return ok();
}

/**
 * Choose a new password. The user is signed in by the recovery link (`/auth/confirm`), so this
 * needs a verified session, and then ends every other session of the account.
 */
export async function resetPassword(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(resetPasswordSchema, readInput(input));
  if (!parsed.ok) return parsed.result;
  const { password } = parsed.data;

  // Rate-limited before the session is read (reading it can call Auth). Per IP only: the user is
  // already signed in by the link, and the login preset leaves room for typing mistakes.
  const refused = await protect("login");
  if (refused) return refused;
  const user = await getCurrentUser();
  if (user === UNAVAILABLE) return fail("unavailable");
  if (!user) return fail("unauthenticated");

  const { supabase, guard } = await authClient();
  const outcome = await runAuth(guard, () => supabase.auth.updateUser({ password }));
  if (outcome.status !== "done") return noAnswer(guard);
  if (outcome.value.error) return changeErrorResult(guard, outcome.value.error);
  // Best effort: a stolen session must not outlive the reset. This one stays signed in.
  await runAuth(guard, () => supabase.auth.signOut({ scope: "others" }));
  redirect(DEFAULT_AFTER_LOGIN);
}

/**
 * Sign out of this session only (`scope: "local"`: the server revokes it, other devices stay
 * signed in) and clear its cookies, whether or not Auth could be reached. Redirects to login.
 *
 * Never rate-limited and never refused: a refused sign-out would leave a shared venue device
 * signed in (at a shift change, many staff sign out from one IP). There is nothing to guess
 * here, and Server Actions already get Next's origin check.
 */
export async function signOut(input?: unknown): Promise<ActionResult> {
  const { supabase, guard } = await authClient();
  await runAuth(guard, () => supabase.auth.signOut({ scope: "local" }));

  // `signOut` clears them when Auth answers; when it does not, the browser still forgets us.
  const store = await cookies();
  for (const { name } of store.getAll()) if (name.startsWith("sb-")) store.delete(name);
  // Back to the login page, and on to `next` after the next sign-in when it is a safe same-site
  // path (for example the invite link, after "sign out and use the invited address").
  redirect(loginUrl(readInput(input).next));
}
