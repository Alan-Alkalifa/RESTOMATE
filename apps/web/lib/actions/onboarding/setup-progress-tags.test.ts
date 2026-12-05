// The staff actions that change the "invite staff" item refresh its tag, for the right org, and
// only after the change succeeded.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const updated = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => updated.push(tag),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const CLIENT_ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VERIFIED_ORG = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INVITATIONS_ORG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const USER = "11111111-1111-4111-8111-111111111111";
const ROLE = "66666666-6666-4666-8666-666666666666";
const INVITATION = "77777777-7777-4777-8777-777777777777";

const world = {} as { error: unknown };

vi.mock("../../arcjet/invitation", () => ({
  protectInvitationSend: async () => ({ allowed: true }),
  protectInvitationPreview: async () => ({ allowed: true }),
}));
vi.mock("../staff/email", () => ({ sendInvitationEmail: async () => ({ ok: true }) }));
vi.mock("../../auth/user", async (original) => ({
  ...(await original<typeof import("../../auth/user")>()),
  getCurrentUser: async () => ({ id: USER, email: "me@example.com" }),
}));
vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  refreshMemberAccess: vi.fn(),
  // The verified org differs from what the client sent, to show which one is tagged.
  getOrgContext: async () => ({
    ok: true,
    ctx: {
      user: { id: USER },
      org: { id: VERIFIED_ORG, slug: "warung", name: "Warung" },
      permissions: new Set(["staff.manage"]),
    },
  }),
}));
vi.mock("../../supabase/admin", () => ({
  createAdminClient: () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: { id: INVITATION, email: "a@example.com", role_id: ROLE },
        error: null,
      }),
    };
    return { from: () => query };
  },
}));
vi.mock("../../supabase/server", () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: { name: "Cashier" }, error: null }),
    };
    return {
      from: () => query,
      rpc: async (fn: string) => {
        if (world.error) return { data: null, error: world.error };
        if (fn === "accept_invitation")
          return {
            data: [{ joined_org_id: INVITATIONS_ORG, joined_org_slug: "other" }],
            error: null,
          };
        return { data: INVITATION, error: null };
      },
    };
  },
}));

import {
  acceptInvitation,
  inviteStaff,
  resendInvitation,
  revokeInvitation,
} from "../staff/actions";
import { setupProgressTag } from "./setup-progress-keys";

const ref = { orgId: CLIENT_ORG, invitationId: INVITATION };
const cases = [
  [
    "inviteStaff",
    () =>
      inviteStaff({ orgId: CLIENT_ORG, email: "a@example.com", roleId: ROLE, allLocations: true }),
    VERIFIED_ORG,
  ],
  ["resendInvitation", () => resendInvitation(ref), VERIFIED_ORG],
  ["revokeInvitation", () => revokeInvitation(ref), VERIFIED_ORG],
  // The org is the invitation's, from the database: anything else the client sends is ignored.
  [
    "acceptInvitation",
    () => acceptInvitation({ token: "A".repeat(43), orgId: CLIENT_ORG }),
    INVITATIONS_ORG,
  ],
] as const;

beforeEach(() => {
  updated.length = 0;
  world.error = null;
});

describe.each(cases)("%s", (_name, run, org) => {
  it("refreshes the setup progress of the right org", async () => {
    expect(await run()).toMatchObject({ ok: true });
    expect(updated).toEqual([setupProgressTag(org)]);
  });

  it("refreshes nothing when the change fails", async () => {
    world.error = { code: "P0001", message: "FORBIDDEN" };
    expect(await run()).toMatchObject({ ok: false });
    expect(updated).toEqual([]);
  });
});
