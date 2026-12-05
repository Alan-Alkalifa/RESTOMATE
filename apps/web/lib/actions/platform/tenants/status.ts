"use server";

import {
  type ActionResult,
  fail,
  ok,
  refreshMemberAccess,
  refreshOrgPackage,
  requirePlatformAdmin,
} from "../../../auth";
import { createAdminClient } from "../../../supabase/admin";
import { readInput } from "../../auth/schemas";
import { fieldErrorsOf } from "./schemas";
import { setTenantStatusSchema } from "./status-schemas";

/*
 * Platform admin: suspend and reactivate a restaurant (M1-BE-05). `requirePlatformAdmin()` first,
 * then `admin_set_org_status` with the service role: it changes the status and writes the audit row
 * (actor and reason) in one transaction. The reason is not logged or sent anywhere else.
 *
 * The block is immediate because the database checks the organization's status on every request.
 * The admin pages answer `org_suspended` (suspended notice) and the customer site answers
 * "suspended" from `get_storefront`.
 */

function statusErrorResult(error: { code?: unknown; message?: unknown }): ReturnType<typeof fail> {
  switch (error.message) {
    case "NOT_PLATFORM_ADMIN":
      return fail("not_platform_admin");
    case "ORG_NOT_FOUND":
      return fail("not_found");
    case "STATUS_UNCHANGED":
      return fail("conflict", { form: ["platform.status.unchanged"] });
    case "STATUS_INVALID":
      return fail("validation", { status: ["platform.status.invalid"] });
    case "REASON_INVALID":
      return fail("validation", { reason: ["platform.reason.invalid"] });
  }
  // No SQLSTATE: no answer from the database. 57014: statement timeout.
  return fail(!error.code || error.code === "57014" ? "unavailable" : "unknown");
}

/** `input`: `orgId`, `status` (`"suspended"` or `"active"`) and a `reason` of 3 to 500 characters. */
export async function setTenantStatus(input: unknown): Promise<ActionResult<void>> {
  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin;
  const parsed = setTenantStatusSchema.safeParse(readInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const { orgId, status, reason } = parsed.data;

  const db = createAdminClient();
  const { error } = await db.rpc("admin_set_org_status", {
    p_org_id: orgId,
    p_status: status,
    p_reason: reason,
    p_actor_id: admin.data.userId,
  });
  if (error) return statusErrorResult(error);

  // Drop the tenant's cached access. The change is already made, so a failed lookup here is not a
  // failed action: those caches are private and short-lived, and the database decides anyway.
  refreshOrgPackage(orgId);
  const members = await db.from("organization_members").select("user_id").eq("org_id", orgId);
  for (const member of members.data ?? []) refreshMemberAccess(orgId, member.user_id);
  return ok();
}
