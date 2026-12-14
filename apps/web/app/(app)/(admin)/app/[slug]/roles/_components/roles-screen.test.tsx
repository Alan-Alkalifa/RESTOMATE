// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  createRole: vi.fn(),
  updateRole: vi.fn(),
  deleteRole: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/actions/roles/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import type { RoleView } from "../_lib/groups";
import { RolesScreen } from "./roles-screen";

const owner: RoleView = {
  id: "r1",
  name: "Owner",
  description: null,
  isSystem: true,
  systemKey: "owner",
  permissions: ["menu.manage", "staff.manage"],
  memberCount: 1,
};
const custom: RoleView = {
  id: "r2",
  name: "Supervisor",
  description: null,
  isSystem: false,
  systemKey: null,
  permissions: ["menu.manage"],
  memberCount: 2,
};

const show = (
  canCustomize: boolean,
  held = ["menu.manage", "staff.manage", "pos.use"],
  locale: "en" | "id" = "en",
) =>
  render(
    <MotionProvider>
      <I18nProvider locale={locale} messages={messages[locale]}>
        <RolesScreen
          orgId="o1"
          slug="demo"
          roles={[owner, custom]}
          held={held}
          canCustomize={canCustomize}
        />
      </I18nProvider>
    </MotionProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("roles screen", () => {
  it("locks create and edit when the package lacks custom roles, but keeps delete", () => {
    show(false);
    expect(
      (screen.getByRole("button", { name: "Create role" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText("Your plan doesn't include custom roles")).toBeTruthy();
    // The disabled button says why, to a screen reader too.
    expect(
      screen.getByRole("button", { name: "Create role" }).getAttribute("aria-describedby"),
    ).toBe("roles-locked");
    const row = screen.getByText("Supervisor").closest("tr")!;
    expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(
      (within(row).getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("never offers edit or delete for a built-in role", () => {
    show(true);
    const row = screen.getByText("Owner").closest("tr")!;
    expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Delete" })).toBeNull();
    expect(within(row).getByRole("button", { name: "View" })).toBeTruthy();
  });

  it("creates a role with the ticked permissions and the clear-all marker", async () => {
    actions.createRole.mockResolvedValue({ ok: true, data: { roleId: "r3" } });
    show(true);
    await userEvent.click(screen.getByRole("button", { name: "Create role" }));
    await userEvent.type(screen.getByLabelText(/role name/i), "Floor lead");
    await userEvent.click(screen.getByLabelText("Use the POS"));
    // A permission the caller doesn't hold can't be ticked.
    expect((screen.getByLabelText("Manage billing") as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getAllByRole("button", { name: "Create role" }).at(-1)!);
    expect(actions.createRole).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "o1",
        name: "Floor lead",
        permissions: ["pos.use"],
        permissions_submitted: "1",
      }),
    );
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("shows the server's message when a name is taken", async () => {
    actions.createRole.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { name: ["roles.name.taken"] } },
    });
    show(true);
    await userEvent.click(screen.getByRole("button", { name: "Create role" }));
    await userEvent.type(screen.getByLabelText(/role name/i), "Supervisor");
    await userEvent.click(screen.getAllByRole("button", { name: "Create role" }).at(-1)!);
    expect(await screen.findByText(messages.en["roles.name.taken"])).toBeTruthy();
  });

  const offline = () => Promise.reject(new TypeError("Failed to fetch"));

  it.each(["en", "id"] as const)(
    "keeps the dialog and its input when a save never reaches the server (%s)",
    async (locale) => {
      const m = messages[locale];
      actions.createRole.mockImplementation(offline);
      actions.updateRole.mockImplementation(offline);
      actions.deleteRole.mockImplementation(offline);
      show(true, undefined, locale);
      const name = () => screen.getByLabelText(new RegExp(m["roles.screen.name"], "i"));
      const row = () => screen.getByText("Supervisor").closest("tr")!;

      await userEvent.click(screen.getByRole("button", { name: m["roles.screen.create"] }));
      await userEvent.type(name(), "Floor lead");
      await userEvent.click(
        screen.getAllByRole("button", { name: m["roles.screen.create.submit"] }).at(-1)!,
      );
      expect((await screen.findByRole("alert")).textContent).toBe(m["error.unavailable"]);
      expect((name() as HTMLInputElement).value).toBe("Floor lead");
      await userEvent.click(screen.getByRole("button", { name: m["common.cancel"] }));

      await userEvent.click(within(row()).getByRole("button", { name: m["staff.screen.edit"] }));
      await userEvent.type(name(), " 2");
      await userEvent.click(screen.getByRole("button", { name: m["common.save"] }));
      expect((await screen.findByRole("alert")).textContent).toBe(m["error.unavailable"]);
      expect((name() as HTMLInputElement).value).toBe("Supervisor 2");
      await userEvent.click(screen.getByRole("button", { name: m["common.cancel"] }));

      await userEvent.click(within(row()).getByRole("button", { name: m["roles.screen.delete"] }));
      const dialog = screen.getByRole("dialog");
      await userEvent.click(within(dialog).getByRole("button", { name: m["roles.screen.delete"] }));
      // Inside the dialog: anything outside a modal is hidden behind it.
      expect((await within(dialog).findByRole("alert")).textContent).toBe(m["error.unavailable"]);
      expect(dialog.hasAttribute("open")).toBe(true);
      expect(nav.refresh).not.toHaveBeenCalled();
    },
  );
});
