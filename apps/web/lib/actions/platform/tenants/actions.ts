"use server";

import { type ActionResult, fail, ok, requirePlatformAdmin } from "../../../auth";
import { createAdminClient } from "../../../supabase/admin";
import { createDeadlineGuard } from "../../../supabase/fetch";
import { createStatelessAuthClient } from "../../../supabase/stateless";
import { readInput } from "../../auth/schemas";
import {
  TENANT_AUDIT_LIMIT,
  type TenantDetail,
  type TenantList,
  type Usage,
  fieldErrorsOf,
  listTenantsSchema,
  ownerPasswordResetSchema,
  tenantListRowsSchema,
  tenantSchema,
} from "./schemas";

/*
 * Platform admin: tenants (M1-BE-04). Every export starts with `requirePlatformAdmin()`, before the
 * input is read, and only then uses the service role (which bypasses RLS). Results carry owner names
 * and emails for the admin's screen; nothing is logged, sent to analytics or cached.
 */

/**
 * Search and page through every restaurant, newest signup first. Read it inside `<Suspense>`.
 * `input`: `search`, `packageKey`, `status`, `page`, `pageSize`, all optional (for example the
 * page's search params).
 */
export async function listTenants(input: unknown = {}): Promise<ActionResult<TenantList>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = listTenantsSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { search, packageKey, status, page, pageSize } = parsed.data;

  const { data, error } = await createAdminClient().rpc("platform_list_tenants", {
    p_search: search,
    p_package_key: packageKey,
    p_status: status,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) return fail("unavailable");
  const rows = tenantListRowsSchema.safeParse(data);
  if (!rows.success) return fail("unavailable");

  return ok({
    total: rows.data.total,
    page,
    pageSize,
    tenants: rows.data.items.map((r) => ({
      orgId: r.id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      signedUpAt: r.created_at,
      plan:
        r.package_key !== null && r.package_name !== null && r.subscription_status !== null
          ? {
              key: r.package_key,
              name: r.package_name,
              subscriptionStatus: r.subscription_status,
            }
          : null,
      locationCount: r.location_count,
      lastActivityAt: r.last_activity_at,
    })),
  });
}

/** The only audit entries whose `metadata.reason` is handed out (`admin_set_org_status`). */
const STATUS_ACTIONS = ["platform.org_suspended", "platform.org_reactivated"];

/** Nothing else in `metadata` leaves the server. */
function reasonOf(entry: { action: string; metadata: unknown }): string | null {
  if (!STATUS_ACTIONS.includes(entry.action)) return null;
  const reason = (entry.metadata as { reason?: unknown } | null)?.reason;
  return typeof reason === "string" ? reason : null;
}

/** The user ids of an organization's active Owners. */
async function activeOwnerIds(
  db: ReturnType<typeof createAdminClient>,
  orgId: string,
): Promise<string[] | null> {
  const role = await db
    .from("roles")
    .select("id")
    .eq("org_id", orgId)
    .eq("system_key", "owner")
    .maybeSingle();
  if (role.error) return null;
  if (!role.data) return [];
  const members = await db
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("role_id", role.data.id)
    .eq("status", "active");
  if (members.error) return null;
  return members.data.map((m) => m.user_id);
}

/** One restaurant: usage against its plan, subscription history, owners and recent audit entries. */
export async function getTenant(input: unknown): Promise<ActionResult<TenantDetail>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = tenantSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { orgId } = parsed.data;

  const db = createAdminClient();
  const org = await db
    .from("organizations")
    .select("id, name, slug, status, currency, timezone, created_at")
    .eq("id", orgId)
    .maybeSingle();
  if (org.error) return fail("unavailable");
  if (!org.data) return fail("not_found");
  const { status } = org.data;
  if (status !== "active" && status !== "suspended") return fail("unavailable");

  const [locations, tables, staff, subscriptions, audit, ownerIds] = await Promise.all([
    // Active ones, as the location limit counts.
    db
      .from("locations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true),
    db
      .from("tables")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true),
    // The count the staff limit enforces: active members plus open invitations.
    db.rpc("platform_tenant_staff_usage", { p_org_id: orgId }),
    db
      .from("subscriptions")
      .select(
        "id, status, trial_ends_at, current_period_start, current_period_end, canceled_at, created_at, packages!inner(key, name, max_locations, max_staff, max_tables)",
      )
      .eq("org_id", orgId)
      .order("created_at", { ascending: false }),
    db
      .from("audit_logs")
      .select("id, action, entity_type, entity_id, actor_id, metadata, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(TENANT_AUDIT_LIMIT),
    activeOwnerIds(db, orgId),
  ]);
  if (
    locations.error ||
    tables.error ||
    staff.error ||
    subscriptions.error ||
    audit.error ||
    !ownerIds
  ) {
    return fail("unavailable");
  }
  if (locations.count === null || tables.count === null || typeof staff.data !== "number") {
    return fail("unavailable");
  }

  const profiles = ownerIds.length
    ? await db.from("profiles").select("id, full_name, email").in("id", ownerIds)
    : { data: [], error: null };
  if (profiles.error) return fail("unavailable");

  // As the database's own limit check: the current subscription's package, and none means 0.
  const current = subscriptions.data.find((s) =>
    ["trialing", "active", "past_due"].includes(s.status),
  );
  const usage = (used: number, key: "max_locations" | "max_staff" | "max_tables"): Usage => ({
    used,
    limit: current ? current.packages[key] : 0,
  });

  return ok({
    tenant: {
      orgId: org.data.id,
      name: org.data.name,
      slug: org.data.slug,
      status,
      currency: org.data.currency,
      timezone: org.data.timezone,
      signedUpAt: org.data.created_at,
    },
    usage: {
      locations: usage(locations.count, "max_locations"),
      staff: usage(staff.data, "max_staff"),
      tables: usage(tables.count, "max_tables"),
    },
    subscriptions: subscriptions.data.map((s) => ({
      id: s.id,
      packageKey: s.packages.key,
      packageName: s.packages.name,
      status: s.status,
      trialEndsAt: s.trial_ends_at,
      currentPeriodStart: s.current_period_start,
      currentPeriodEnd: s.current_period_end,
      canceledAt: s.canceled_at,
      createdAt: s.created_at,
    })),
    owners: profiles.data.map((p) => ({ userId: p.id, fullName: p.full_name, email: p.email })),
    audit: audit.data.map((a) => ({
      id: a.id,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      actorId: a.actor_id,
      reason: reasonOf(a),
      createdAt: a.created_at,
    })),
  });
}

/**
 * Send the password-reset email to one of a restaurant's owners, through Supabase Auth (the same
 * email and link as "forgot password"). The audit entry is written first: if it can't be, nothing
 * is sent. So an entry means "requested", also when the email then fails.
 */
export async function sendOwnerPasswordReset(input: unknown): Promise<ActionResult<void>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = ownerPasswordResetSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { orgId, userId } = parsed.data;

  const db = createAdminClient();
  const ownerIds = await activeOwnerIds(db, orgId);
  if (!ownerIds) return fail("unavailable");
  // Also for an unknown organization, or a user who is not (or no longer) its owner.
  if (!ownerIds.includes(userId)) return fail("not_found");

  const profile = await db.from("profiles").select("email").eq("id", userId).maybeSingle();
  if (profile.error) return fail("unavailable");
  const email = profile.data?.email;
  if (!email) return fail("not_found");

  const audit = await db.from("audit_logs").insert({
    org_id: orgId,
    actor_id: admin.data.userId,
    action: "platform.owner_password_reset_requested",
    entity_type: "user",
    entity_id: userId,
  });
  if (audit.error) return fail("unavailable");

  // Cookie-free, so the admin's own session is not touched.
  const guard = createDeadlineGuard();
  try {
    const outcome = await guard.run(() =>
      createStatelessAuthClient(guard).auth.resetPasswordForEmail(email),
    );
    if (outcome.status !== "done") return fail("unavailable");
    const { error } = outcome.value;
    if (!error) return ok();
    return fail(error.status === 429 ? "rate_limited" : "unavailable");
  } catch {
    return fail("unavailable");
  }
}
