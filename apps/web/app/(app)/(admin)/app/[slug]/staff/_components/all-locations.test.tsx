// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import type { MemberRow } from "@/lib/actions/staff/actions";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  changeMemberRole: vi.fn(),
  setMemberLocations: vi.fn(),
  inviteStaff: vi.fn(),
}));
vi.mock("@/lib/actions/staff/actions", () => actions);

import { EditMemberDialog } from "./edit-member-dialog";
import { InviteDialog } from "./invite-dialog";

const ORG = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const CASHIER = "33333333-3333-4333-8333-333333333333";
const CENTRAL = "44444444-4444-4444-8444-444444444444";
const roles = [{ id: CASHIER, name: "Cashier" }];
const locations = [{ id: CENTRAL, name: "Central" }];
const ALL = messages.en["staff.screen.locations.all_option"];

const member = (more: Partial<MemberRow> = {}): MemberRow => ({
  memberId: MEMBER,
  userId: "u",
  fullName: "Sari",
  email: "sari@example.test",
  isSelf: false,
  roleId: CASHIER,
  roleName: "Cashier",
  roleKey: "cashier",
  status: "active",
  deactivatedAt: null,
  allLocations: false,
  locationIds: [CENTRAL],
  ...more,
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  actions.setMemberLocations.mockResolvedValue({ ok: true });
  actions.inviteStaff.mockResolvedValue({ ok: true, data: { emailSent: true } });
});
afterEach(cleanup);

const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

function edit(who: MemberRow) {
  const onDone = vi.fn();
  render(
    <I18nProvider locale="en" messages={messages.en}>
      <EditMemberDialog
        member={who}
        orgId={ORG}
        roles={roles}
        locations={locations}
        onClose={() => {}}
        onDone={onDone}
      />
    </I18nProvider>,
  );
  return { user: userEvent.setup(), onDone };
}
const save = () => screen.getByRole("button", { name: messages.en["common.save"] });

describe("all locations", () => {
  it("switches a member from a list to all, sending no list", async () => {
    const { user, onDone } = edit(member());
    await user.click(box(ALL));
    expect(box("Central").matches(":disabled")).toBe(true);
    await user.click(save());
    expect(actions.setMemberLocations).toHaveBeenCalledWith({
      orgId: ORG,
      memberId: MEMBER,
      allLocations: true,
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it("switches a member from all back to a list, sending no flag", async () => {
    const { user } = edit(member({ allLocations: true, locationIds: [] }));
    expect(box(ALL).checked).toBe(true);
    await user.click(box(ALL));
    await user.click(box("Central"));
    await user.click(save());
    expect(actions.setMemberLocations).toHaveBeenCalledWith({
      orgId: ORG,
      memberId: MEMBER,
      locationIds: [CENTRAL],
    });
  });

  it("saves nothing when nothing changed, and shows the contract's key on a refusal", async () => {
    const { user, onDone } = edit(member({ allLocations: true, locationIds: [] }));
    await user.click(save());
    expect(actions.setMemberLocations).not.toHaveBeenCalled();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    cleanup();

    actions.setMemberLocations.mockResolvedValue({
      ok: false,
      error: { code: "validation", fieldErrors: { locationIds: ["staff.locations.invalid"] } },
    });
    const again = edit(member());
    await again.user.click(box(ALL));
    await again.user.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.en["staff.locations.invalid"],
    );
  });

  it("invites with all locations and no list", async () => {
    const onDone = vi.fn();
    render(
      <I18nProvider locale="en" messages={messages.en}>
        <InviteDialog
          open
          onClose={() => {}}
          orgId={ORG}
          roles={roles}
          locations={locations}
          onDone={onDone}
        />
      </I18nProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "new@example.test");
    await user.selectOptions(screen.getByRole("combobox"), CASHIER);
    await user.click(box("Central"));
    await user.click(box(ALL));
    await user.click(
      screen.getByRole("button", { name: messages.en["staff.screen.invite.submit"] }),
    );
    expect(actions.inviteStaff).toHaveBeenCalledWith({
      orgId: ORG,
      email: "new@example.test",
      roleId: CASHIER,
      allLocations: true,
      locationIds: [],
    });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
  });

  it("keeps the choice when the request never reaches the server", async () => {
    actions.setMemberLocations.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, onDone } = edit(member());
    await user.click(box(ALL));
    await user.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe(messages.en["error.unavailable"]);
    expect(box(ALL).checked).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
  });
});
