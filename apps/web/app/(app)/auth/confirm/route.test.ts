import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// BUG-015: the real Supabase client and deadline guard, with only the network replaced.
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: vi.fn() }),
}));

import { SUPABASE_DEADLINE_MS } from "../../../../lib/supabase/fetch";
import { GET } from "./route";

const ORIGIN = "https://app.restomate.app";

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

describe.each([
  { type: "signup", page: "/login" },
  { type: "email", page: "/login" },
  { type: "recovery", page: "/forgot-password" },
])("a $type link", ({ type, page }) => {
  async function landsOn() {
    const response = GET(
      new NextRequest(`${ORIGIN}/auth/confirm?token_hash=pkce_0123456789abcdef&type=${type}`),
    );
    await vi.advanceTimersByTimeAsync(SUPABASE_DEADLINE_MS);
    return (await response).headers.get("location");
  }
  const at = (code: string) => `${ORIGIN}${page}?error=${code}`;

  it("says the outcome is unknown when Auth does not answer in time", async () => {
    network(never);
    expect(await landsOn()).toBe(at("outcome_unknown"));
    expect(sent).toEqual(["/auth/v1/verify"]);
  });

  it("says the outcome is unknown when the connection drops after sending", async () => {
    network(failed("ECONNRESET"));
    expect(await landsOn()).toBe(at("outcome_unknown"));
  });

  it("says the outcome is unknown on a server error", async () => {
    network(async () => new Response("{}", { status: 504 }));
    expect(await landsOn()).toBe(at("outcome_unknown"));
  });

  it("says unavailable when Auth refuses the connection", async () => {
    network(failed("ECONNREFUSED"));
    expect(await landsOn()).toBe(at("unavailable"));
  });

  it("says the link is invalid when Auth refuses it", async () => {
    network(async () => Response.json({ code: "otp_expired", msg: "expired" }, { status: 403 }));
    expect(await landsOn()).toBe(at("invalid_link"));
  });
});
