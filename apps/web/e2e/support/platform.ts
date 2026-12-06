import { accessToken, createUser } from "./users";
import { sql } from "./onboarding";

// Helpers for the M1 platform QA: a platform admin (inserted by hand, as the project owner does on staging),
// calls made the way a tenant user or an anonymous client could make them, and Auth called directly.

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const anon = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "";

/** A confirmed user who is also a platform admin. Test data only: it is removed again by `removeAdmin`. */
export async function createPlatformAdmin(email: string): Promise<string> {
  const user = await createUser(email);
  sql(`insert into public.platform_admins (user_id) values ('${user.id}') on conflict do nothing`);
  return user.id;
}

export function removeAdmin(userId: string): void {
  sql(`delete from public.platform_admins where user_id = '${userId}'`);
}

export type Call = { status: number; body: unknown };

/** One REST or RPC call as `email` (a signed-in user) or anonymously (`null`). */
export async function restCall(
  email: string | null,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<Call> {
  const token = email ? await accessToken(email) : anon();
  const res = await fetch(`${url()}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: anon(),
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* keep the text */
  }
  return { status: res.status, body: parsed };
}

/** True when the call was refused or touched no row: an error status, or a success that returned nothing. */
export function refusedOrEmpty(call: Call): boolean {
  if (call.status >= 400) return true;
  return Array.isArray(call.body) && call.body.length === 0;
}

/** Supabase Auth's own sign-up endpoint, called directly: no app between. */
export async function authSignup(email: string): Promise<Call> {
  const res = await fetch(`${url()}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: anon(), "content-type": "application/json" },
    body: JSON.stringify({ email, password: "Qa-Test-Passw0rd!" }),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep the text */
  }
  return { status: res.status, body: parsed };
}

export const setting = (key: string): string =>
  sql(`select value::text from public.platform_settings where key = '${key}'`);

/** Audit rows for one action name, newest first, as `{ actor, reason, entity }`. */
export function auditRows(action: string, entityId?: string) {
  const where = entityId ? `and entity_id = '${entityId}'` : "";
  const raw = sql(
    `select coalesce(json_agg(json_build_object('actor', actor_id, 'reason', metadata->>'reason', 'entity', entity_id) order by created_at desc), '[]') from public.audit_logs where action = '${action}' ${where}`,
  );
  return JSON.parse(raw) as Array<{
    actor: string | null;
    reason: string | null;
    entity: string | null;
  }>;
}
