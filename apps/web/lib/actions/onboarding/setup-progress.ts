import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import {
  type ActionResult,
  AuthUnavailableError,
  UUID,
  fail,
  getOrgContext,
  ok,
  requirePermission,
  requireUser,
} from "../../auth";
import { createAdminClient } from "../../supabase/admin";
import { createClient } from "../../supabase/server";
import {
  type SetupItemKey,
  type SetupProgress,
  SETUP_ITEMS,
  setupProgressTag,
} from "./setup-progress-keys";

/**
 * What the org's data says is done.
 *
 * - Menu: a published, non-archived item in an active category.
 * - Tables: an active table. QR codes follow it: every active table gets its token automatically,
 *   and printing happens in the browser, so it can't be detected.
 * - Invited staff: a second member (members are never deleted), or an invitation that is still
 *   open. A revoked or expired invitation does not count.
 *
 * Private cache: never stored on the server across requests. `userId` and `orgId` are the key.
 * Call only after the permission check. Invitations have no client access, and tables are visible
 * only with `tables.view` at a location, so both are counted with the service role, pinned to the
 * verified org: the answer is about the restaurant, not about what this member can see.
 */
async function loadDone(userId: string, orgId: string) {
  "use cache: private";
  cacheTag(setupProgressTag(orgId));
  cacheLife({ stale: 30 });

  const supabase = await createClient();
  const admin = createAdminClient();
  const [menu, tables, members, invitations] = await Promise.all([
    supabase
      .from("menu_items")
      .select("id, menu_categories!inner(is_active)", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_published", true)
      .is("archived_at", null)
      .eq("menu_categories.is_active", true),
    admin
      .from("tables")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true),
    supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId),
    admin
      .from("staff_invitations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()),
  ]);
  // Thrown, so a failure is never cached or read as "not done".
  const [items, activeTables, memberCount, openInvitations] = [
    menu,
    tables,
    members,
    invitations,
  ].map(({ count, error }) => {
    if (error || count === null) throw new Error("setup_progress_unavailable");
    return count;
  });
  return {
    menu: items! > 0,
    tables: activeTables! > 0,
    invited: memberCount! > 1 || openInvitations! > 0,
  };
}

/**
 * The dashboard's setup checklist, derived from real data on every read, never from a stored tick.
 * For members with `staff.manage` (Owner and Manager by default); render it inside `<Suspense>`.
 * Orders don't exist yet: `test_order` is not available and not done until M3 reads them here, and
 * `complete` counts only the available items.
 */
export async function getSetupProgress(orgId: string): Promise<ActionResult<SetupProgress>> {
  if (typeof orgId !== "string" || !UUID.test(orgId))
    return fail("validation", { orgId: ["onboarding.org.invalid"] });

  let userId: string;
  try {
    userId = (await requireUser({ next: "/app" })).id;
  } catch (error) {
    if (error instanceof AuthUnavailableError) return fail("unavailable");
    throw error; // the redirect to the login page
  }

  const access = await getOrgContext({ orgId });
  if (!access.ok) return fail(access.reason);
  const denied = requirePermission(access.ctx, "staff.manage");
  if (!denied.ok) return denied;

  let done: Awaited<ReturnType<typeof loadDone>>;
  try {
    done = await loadDone(userId, access.ctx.org.id);
  } catch {
    return fail("unavailable");
  }

  const known: Partial<Record<SetupItemKey, boolean>> = {
    menu: done.menu,
    tables: done.tables,
    qr_codes: done.tables,
    invite_staff: done.invited,
  };
  const items = SETUP_ITEMS.map((key) => ({
    key,
    done: known[key] ?? false,
    available: key in known,
  }));
  return ok({ items, complete: items.every((i) => i.done || !i.available) });
}
