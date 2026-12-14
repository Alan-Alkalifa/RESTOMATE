import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// BUG-014: the real Supabase clients and deadline guard, with only the network replaced.
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock("../../analytics/funnel", () => ({ trackSignupCompleted: vi.fn() }));
vi.mock("../../arcjet/auth", () => ({ protectAuth: async () => ({ allowed: true }) }));

const signedIn = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock("../../auth/user", async (original) => ({
  ...(await original<typeof import("../../auth/user")>()),
  getCurrentUser: async () => signedIn.user,
}));

// The recovery session the reset-password screen has: valid for an hour, so nothing is refreshed.
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const session = {
  access_token: `${encode({ alg: "HS256" })}.${encode({ sub: "u1", exp: expiresAt })}.c2ln`,
  refresh_token: "refresh",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: expiresAt,
  user: { id: "u1", email: "owner@example.com" },
};
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [{ name: "sb-abcdefgh-auth-token", value: JSON.stringify(session) }],
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));

import { SUPABASE_DEADLINE_MS } from "../../supabase/fetch";
import { requestPasswordReset, resendConfirmation, resetPassword, signup } from "./actions";

const email = "owner@example.com";
const password = "a-new-password";
const actions = [
  { name: "signup", path: "/auth/v1/signup", run: () => signup({ email, password }) },
  {
    name: "requestPasswordReset",
    path: "/auth/v1/recover",
    run: () => requestPasswordReset({ email }),
  },
  { name: "resendConfirmation", path: "/auth/v1/resend", run: () => resendConfirmation({ email }) },
  {
    name: "resetPassword",
    path: "/auth/v1/user",
    signedIn: true,
    run: () => resetPassword({ password, confirmPassword: password }),
  },
];

let sent: string[] = [];
function network(answer: (signal: AbortSignal) => Promise<Response>) {
  vi.stubGlobal("fetch", (input: string | URL, init: RequestInit) => {
    sent.push(new URL(String(input)).pathname);
    return answer(init.signal!);
  });
}
const never = (signal: AbortSignal) =>
  new Promise<Response>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
const failed = (code: string) => () =>
  Promise.reject(new TypeError("fetch failed", { cause: { code } }));

beforeEach(() => {
  sent = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key-not-real");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(actions)("$name", (action) => {
  async function answer() {
    signedIn.user = action.signedIn ? { id: "u1", email } : null;
    const result = action.run();
    await vi.advanceTimersByTimeAsync(SUPABASE_DEADLINE_MS);
    return result;
  }
  const code = (value: string) => ({ ok: false, error: { code: value } });

  it("says the outcome is unknown when the sent request gets no answer in time", async () => {
    network(never);
    expect(await answer()).toEqual(code("outcome_unknown"));
    expect(sent).toEqual([action.path]);
  });

  it("says the outcome is unknown when the connection drops after sending", async () => {
    network(failed("ECONNRESET"));
    expect(await answer()).toEqual(code("outcome_unknown"));
  });

  it("says the outcome is unknown when the gateway times out", async () => {
    network(async () => new Response("{}", { status: 504 }));
    expect(await answer()).toEqual(code("outcome_unknown"));
  });

  it("says unavailable when the request never reached Auth", async () => {
    network(failed("ECONNREFUSED"));
    expect(await answer()).toEqual(code("unavailable"));
  });
});
