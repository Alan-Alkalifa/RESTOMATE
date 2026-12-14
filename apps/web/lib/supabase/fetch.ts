/**
 * Deadlines for Supabase network calls. supabase-js retries a failed Auth call with back-off for
 * about 30 seconds, and the server and admin clients had no timeout at all, so one outage would
 * stall every request that touches Supabase. The two kinds of call need different rules:
 *
 *  - Auth (`/auth/v1/...`): short, `SUPABASE_DEADLINE_MS` (2.5 s). The first timeout or network
 *    failure aborts every other Auth call on that client, which ends supabase-js's retries so they
 *    fail at once instead of backing off. `run()` also bounds a whole Auth operation (for example
 *    `auth.getClaims()` with its refresh) and says which way it ended.
 *  - Everything else (`/rest/v1`, `/storage/v1`, `/functions/v1`): a per-call timeout only,
 *    `DATA_DEADLINE_MS` (10 s, overridable per guard). A slow report or export is not an outage:
 *    nothing else on the client is aborted, and a call under the limit is never cut short.
 *
 * A guard also remembers whether a call that changes something (sign up, reset mail, new password)
 * may have reached Auth without Auth refusing it: `mayHaveChanged()`. A missed deadline does not
 * undo what Auth is already doing (BUG-014).
 *
 * A guard belongs to ONE client (create the client and its guard together, per request).
 * No error text or value is logged or kept here; the caller logs a code if it wants one.
 */

export const SUPABASE_DEADLINE_MS = 2500;
export const DATA_DEADLINE_MS = 10_000;

export type GuardOutcome<T> = { status: "done"; value: T } | { status: "timeout" | "failed" };

export type DeadlineGuard = {
  /** Pass as `global.fetch` to a Supabase client. */
  fetch: typeof fetch;
  run<T>(operation: () => Promise<T>): Promise<GuardOutcome<T>>;
  /**
   * True when an Auth call that changes something was sent and Auth has not refused it: no answer
   * in time, a connection lost after sending, or any answer that is not a 4xx. False when none was
   * sent, or it certainly never arrived. Ask only after a failure.
   */
  mayHaveChanged(): boolean;
};

export type GuardOptions = {
  /** Auth call and `run()` deadline. Default `SUPABASE_DEADLINE_MS`. */
  authMs?: number;
  /** Per-call deadline for database, storage and function calls. Default `DATA_DEADLINE_MS`. */
  dataMs?: number;
};

const isAuthCall = (input: Parameters<typeof fetch>[0]): boolean => {
  try {
    const raw = typeof input === "string" || input instanceof URL ? input : input.url;
    return new URL(raw).pathname.startsWith("/auth/v1/");
  } catch {
    return false; // not a URL we can read: treated as data, which never aborts anything else
  }
};

/** A sign-in token refresh also POSTs, but it is not the change the caller asked for. */
const isChange = (input: Parameters<typeof fetch>[0], init?: RequestInit): boolean => {
  const request = typeof input === "string" || input instanceof URL ? undefined : input;
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  return !new URL(request ? request.url : String(input)).pathname.endsWith("/token");
};

/** Errors that happen while connecting, so the request never left this server. */
const NOT_SENT = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const neverSent = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: unknown; errors?: unknown } } | null)?.cause;
  // More than one address tried: every attempt must have failed while connecting.
  const attempts = Array.isArray(cause?.errors) ? cause.errors : [cause];
  return (
    attempts.length > 0 &&
    attempts.every((e) => NOT_SENT.has(String((e as { code?: unknown } | undefined)?.code)))
  );
};

/** Auth turned the request down. 408 and 499 say the connection gave up, not that Auth did. */
const isRefusal = (status: number) =>
  status >= 400 && status < 500 && status !== 408 && status !== 499;

export function createDeadlineGuard(options: GuardOptions = {}): DeadlineGuard {
  const authMs = options.authMs ?? SUPABASE_DEADLINE_MS;
  const dataMs = options.dataMs ?? DATA_DEADLINE_MS;
  const authController = new AbortController(); // ends every Auth call on this client
  let timedOut = false;
  let changes = 0; // changing calls sent and not refused
  let markFailed: () => void = () => {};
  const failed = new Promise<void>((resolve) => {
    markFailed = resolve;
  });
  const stopAuth = () => {
    timedOut = true;
    authController.abort();
  };

  const guardedFetch: typeof fetch = async (input, init) => {
    if (!isAuthCall(input)) {
      // Data: this call only. A timeout or failure here says nothing about the rest.
      const call = new AbortController();
      const timer = setTimeout(() => call.abort(), dataMs);
      try {
        return await fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, call.signal]) : call.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    }

    const timer = setTimeout(stopAuth, authMs);
    const signal = init?.signal
      ? AbortSignal.any([init.signal, authController.signal])
      : authController.signal;
    // An already aborted signal means fetch sends nothing.
    const change = !signal.aborted && isChange(input, init);
    if (change) changes += 1;
    try {
      const response = await fetch(input, { ...init, signal });
      if (change && isRefusal(response.status)) changes -= 1;
      return response;
    } catch (error) {
      if (change && neverSent(error)) changes -= 1;
      // A network failure or an abort: no other Auth call on this client may retry or wait.
      authController.abort();
      markFailed();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  async function run<T>(operation: () => Promise<T>): Promise<GuardOutcome<T>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The deadline timer is set first, so a call that times out at the same moment reads as
    // a timeout and not as a network failure.
    const deadline = new Promise<GuardOutcome<T>>((resolve) => {
      timer = setTimeout(() => {
        stopAuth();
        resolve({ status: "timeout" });
      }, authMs);
    });
    const attempt = operation().then((value): GuardOutcome<T> => ({ status: "done", value }));
    attempt.catch(() => {}); // If the race is lost, a later rejection is not unhandled.
    try {
      return await Promise.race([
        attempt,
        deadline,
        failed.then((): GuardOutcome<T> => ({ status: timedOut ? "timeout" : "failed" })),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return { fetch: guardedFetch, run, mayHaveChanged: () => changes > 0 };
}
