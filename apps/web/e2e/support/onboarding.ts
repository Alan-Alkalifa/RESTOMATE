import { execFileSync } from "node:child_process";
import { accessToken } from "./users";

// Helpers for the M1 onboarding QA: read what the database holds, call the RPCs and Storage the way a
// hostile client would (no screen in between), and judge whether a restaurant is whole.

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const anon = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "";

/** Runs SQL as the database owner in the local container and returns the single value it prints. */
export function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "exec",
      "supabase_db_restomate",
      "psql",
      "-U",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      query,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .trim();
}

const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;

export type RpcResult = { ok: boolean; status: number; body: Record<string, unknown> | unknown[] };

/** Calls a public RPC as `email`, as a client holding that user's token would. */
export async function rpcAs(
  email: string,
  fn: string,
  args: Record<string, unknown>,
): Promise<RpcResult> {
  const token = await accessToken(email);
  const res = await fetch(`${url()}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: anon(),
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, body: text ? JSON.parse(text) : {} };
}

/** The message an RPC refusal carries (the code the database raised, such as SLUG_TAKEN). */
export const refusal = (result: RpcResult): string =>
  String((result.body as { message?: string }).message ?? "");

export const orgId = (slug: string): string =>
  sql(`select id from public.organizations where slug = ${lit(slug)}`);

export type Shape = {
  orgs: number;
  activeOwners: number;
  systemRoles: number;
  locations: number;
  currentSubscriptions: number;
  step: string;
  completed: boolean;
  audit: Record<string, number>;
};

/** What the database holds for one restaurant, in one query. */
export function shapeOf(slug: string): Shape {
  const raw = sql(`
    select json_build_object(
      'orgs', (select count(*) from public.organizations where slug = ${lit(slug)}),
      'activeOwners', (select count(*) from public.organization_members m
          join public.organizations o on o.id = m.org_id
          join public.roles r on r.id = m.role_id
          where o.slug = ${lit(slug)} and r.system_key = 'owner' and m.status = 'active'),
      'systemRoles', (select count(*) from public.roles r join public.organizations o on o.id = r.org_id
          where o.slug = ${lit(slug)} and r.is_system),
      'locations', (select count(*) from public.locations l join public.organizations o on o.id = l.org_id
          where o.slug = ${lit(slug)}),
      'currentSubscriptions', (select count(*) from public.subscriptions s join public.organizations o on o.id = s.org_id
          where o.slug = ${lit(slug)} and s.status in ('trialing','active','past_due')),
      'step', (select onboarding_step from public.organizations where slug = ${lit(slug)}),
      'completed', (select onboarding_completed_at is not null from public.organizations where slug = ${lit(slug)}),
      'audit', coalesce((select json_object_agg(action, n) from (
          select a.action, count(*) n from public.audit_logs a join public.organizations o on o.id = a.org_id
          where o.slug = ${lit(slug)} group by a.action) t), '{}'::json)
    )`);
  return JSON.parse(raw) as Shape;
}

/** Why a restaurant is not whole. Empty when it is. A whole restaurant has one active Owner, the five
 *  built-in roles, at least one location, one running subscription, and a step that agrees with its
 *  completion time. */
export function partialTenantProblems(slug: string, expectStep?: string): string[] {
  const s = shapeOf(slug);
  const problems: string[] = [];
  if (s.orgs !== 1) return [`expected 1 organization, found ${s.orgs}`];
  if (s.activeOwners !== 1) problems.push(`active owners: ${s.activeOwners}`);
  if (s.systemRoles !== 5) problems.push(`built-in roles: ${s.systemRoles}`);
  if (s.locations < 1) problems.push(`locations: ${s.locations}`);
  if (s.currentSubscriptions !== 1)
    problems.push(`running subscriptions: ${s.currentSubscriptions}`);
  if ((s.step === "done") !== s.completed)
    problems.push(`step ${s.step} but completed=${s.completed}`);
  if (expectStep && s.step !== expectStep)
    problems.push(`step is ${s.step}, expected ${expectStep}`);
  return problems;
}

/** Everything one user owns or belongs to: used to prove a refused attempt left nothing behind. */
export function footprintOf(email: string): { memberships: number; orgs: number } {
  const raw = sql(`
    select json_build_object(
      'memberships', (select count(*) from public.organization_members m join auth.users u on u.id = m.user_id where u.email = ${lit(email)}),
      'orgs', (select count(*) from public.organizations o where exists (
          select 1 from public.organization_members m join auth.users u on u.id = m.user_id
          where m.org_id = o.id and u.email = ${lit(email)}))
    )`);
  return JSON.parse(raw) as { memberships: number; orgs: number };
}

/** A real 1x1 PNG. `extra` appends bytes after the image so two files differ and hash differently. */
export function pngBytes(extra = ""): Buffer {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  return extra ? Buffer.concat([png, Buffer.from(extra)]) : png;
}

/** A file that starts like a PNG and is padded to `bytes`: right type and signature, wrong size. */
export const pngOfSize = (bytes: number): Buffer =>
  Buffer.concat([pngBytes(), Buffer.alloc(Math.max(0, bytes - pngBytes().length))]);

/** Uploads straight to Storage as `email` (or anonymously), with no server action between. */
export async function storageUpload(
  email: string | null,
  objectPath: string,
  bytes: Buffer,
  mime: string,
): Promise<{ status: number; message: string }> {
  const token = email ? await accessToken(email) : anon();
  const res = await fetch(`${url()}/storage/v1/object/org-logos/${objectPath}`, {
    method: "POST",
    headers: { apikey: anon(), authorization: `Bearer ${token}`, "content-type": mime },
    body: new Uint8Array(bytes),
  });
  const text = await res.text();
  return { status: res.status, message: text.slice(0, 200) };
}

/** Public URL status of a stored logo, with its content type. */
export async function publicLogo(objectPath: string): Promise<{ status: number; type: string }> {
  const res = await fetch(`${url()}/storage/v1/object/public/org-logos/${objectPath}`);
  return { status: res.status, type: res.headers.get("content-type") ?? "" };
}
