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
 * Whether anyone has been invited: the org has a second member (members are never deleted), or an
 * invitation that is still open. A revoked or expired invitation does not count.
 *
 * Private cache: never stored on the server across requests. `userId` and `orgId` are the key.
 * Call only after the permission check: invitations have no client access, so they are counted with
 * the service role, pinned to the verified org.
 */
async function loadInvitedStaff(userId: string, orgId: string): Promise<boolean> {
  "use cache: private";
  cacheTag(setupProgressTag(orgId));
  cacheLife({ stale: 30 });

  const supabase = await createClient();
  const [members, invitations] = await Promise.all([
    supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId),
    createAdminClient()
      .from("staff_invitations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()),
  ]);
  // Thrown, so a failure is never cached or read as "nobody".
  if (members.error || invitations.error || members.count === null || invitations.count === null)
    throw new Error("setup_progress_unavailable");
  return members.count > 1 || invitations.count > 0;
}

/**
 * The dashboard's setup checklist, derived from real data on every read, never from a stored tick.
 * For members with `staff.manage` (Owner and Manager by default); render it inside `<Suspense>`.
 * Menu, tables, QR printing and orders don't exist yet: those items are not available and not done
 * until the milestone that builds them reads their data here.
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

  let invited: boolean;
  try {
    invited = await loadInvitedStaff(userId, access.ctx.org.id);
  } catch {
    return fail("unavailable");
  }

  const known: Partial<Record<SetupItemKey, boolean>> = { invite_staff: invited };
  const items = SETUP_ITEMS.map((key) => ({
    key,
    done: known[key] ?? false,
    available: key in known,
  }));
  return ok({ items, complete: items.every((i) => i.done) });
}
