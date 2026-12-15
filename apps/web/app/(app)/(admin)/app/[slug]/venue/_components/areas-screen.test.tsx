// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { Area } from "@/lib/actions/venue/read";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  createArea: vi.fn(),
  renameArea: vi.fn(),
  reorderAreas: vi.fn(),
  setAreaActive: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/actions/venue/actions", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/app/demo/venue",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { AreasScreen } from "./areas-screen";

const ORG = "99999999-9999-4999-8999-999999999999";
const LOC = "88888888-8888-4888-8888-888888888888";
const area = (n: number, name: string, isActive = true): Area => ({
  id: `0000000${n}-0000-4000-8000-00000000000${n}`,
  name,
  sortOrder: n,
  isActive,
});
const A = area(1, "Indoor");
const B = area(2, "Terrace");
const C = area(3, "Garden", false);

const tree = (areas: Area[], canManage = true) => (
  <MotionProvider>
    <I18nProvider locale="en" messages={messages.en}>
      <AreasScreen
        slug="demo"
        orgId={ORG}
        locationId={LOC}
        locationName="Pusat"
        locations={[{ id: LOC, name: "Pusat" }]}
        areas={areas}
        canManage={canManage}
      />
    </I18nProvider>
  </MotionProvider>
);
const show = (areas: Area[], canManage = true) => render(tree(areas, canManage));

const names = () =>
  screen.getAllByRole("listitem").map((li) => li.querySelector("span.truncate")?.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("areas screen", () => {
  it("lists the areas in order with their status", () => {
    show([A, B, C]);
    expect(names()).toEqual(["Indoor", "Terrace", "Garden"]);
    expect(screen.getByText("3 of 50 areas")).toBeTruthy();
    expect(screen.getByText("Disabled")).toBeTruthy();
  });

  it("shows an empty state, and the add form", () => {
    show([]);
    expect(screen.getByText(messages.en["venue.areas.empty.title"])).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add area" })).toBeTruthy();
  });

  it("keeps one add form however often the list is re-read (BUG-025)", () => {
    const error = vi.spyOn(console, "error");
    const view = show([A, B]);
    view.rerender(tree([A, B, C])); // added
    view.rerender(tree([A, { ...B, name: "Patio" }, C])); // renamed
    view.rerender(tree([{ ...B, name: "Patio" }, A, C])); // moved
    expect(screen.getAllByRole("button", { name: "Add area" })).toHaveLength(1);
    expect(names()).toEqual(["Patio", "Indoor", "Garden"]);
    expect(error.mock.calls.flat().join(" ")).not.toContain("same key");
    error.mockRestore();
  });

  it("is read-only without tables.manage", () => {
    show([A, B], false);
    expect(screen.queryByRole("button", { name: "Add area" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Move .* up/ })).toBeNull();
    expect(screen.getByText(messages.en["venue.areas.view_only"])).toBeTruthy();
  });

  it("reorders by keyboard: Move down saves every area's id in the new order and announces it", async () => {
    actions.reorderAreas.mockResolvedValue({ ok: true, data: undefined });
    show([A, B, C]);
    const down = screen.getByRole("button", { name: "Move Indoor down" });
    down.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(actions.reorderAreas).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: LOC,
        areaIds: [B.id, A.id, C.id],
      }),
    );
    expect(names()).toEqual(["Terrace", "Indoor", "Garden"]);
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Indoor moved to position 2 of 3."),
    ).toBe(true);
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("can't move the first area up or the last one down", () => {
    show([A, B]);
    expect(
      (screen.getByRole("button", { name: "Move Indoor up" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Move Terrace down" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("puts the list back and says so when the order is refused", async () => {
    actions.reorderAreas.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["venue.area.order.stale"] } },
    });
    show([A, B]);
    await userEvent.click(screen.getByRole("button", { name: "Move Indoor down" }));
    expect(await screen.findByText(messages.en["venue.area.order.stale"])).toBeTruthy();
    await waitFor(() => expect(names()).toEqual(["Indoor", "Terrace"]));
  });

  // BUG-017: `refresh` is a mock here, so the list is never re-read and the props stay old.
  it("saves a move straight back while the list has not been re-read", async () => {
    actions.reorderAreas.mockResolvedValue({ ok: true, data: undefined });
    show([A, B]);
    await userEvent.click(screen.getByRole("button", { name: "Move Terrace up" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "Move Terrace down" }));
    await waitFor(() => expect(actions.reorderAreas).toHaveBeenCalledTimes(2));
    expect(actions.reorderAreas).toHaveBeenLastCalledWith({
      orgId: ORG,
      locationId: LOC,
      areaIds: [A.id, B.id],
    });
    expect(names()).toEqual(["Indoor", "Terrace"]);
  });

  it("puts back the last saved order, not the one first read, when a later save fails", async () => {
    actions.reorderAreas
      .mockResolvedValueOnce({ ok: true, data: undefined })
      .mockRejectedValueOnce(new Error("offline"));
    show([A, B]);
    await userEvent.click(screen.getByRole("button", { name: "Move Terrace up" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "Move Terrace down" }));
    expect(await screen.findByText(messages.en["error.unavailable"])).toBeTruthy();
    expect(names()).toEqual(["Terrace", "Indoor"]);
  });

  it("adds an area, and shows the server's refusal under the field", async () => {
    actions.createArea.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", fieldErrors: { name: ["venue.area.name.taken"] } },
    });
    show([A]);
    await userEvent.type(screen.getByLabelText("New area name"), "Indoor");
    await userEvent.click(screen.getByRole("button", { name: "Add area" }));
    expect(await screen.findByText(messages.en["venue.area.name.taken"])).toBeTruthy();
    expect((screen.getByLabelText("New area name") as HTMLInputElement).value).toBe("Indoor");

    actions.createArea.mockResolvedValueOnce({ ok: true, data: { areaId: "x" } });
    await userEvent.clear(screen.getByLabelText("New area name"));
    await userEvent.type(screen.getByLabelText("New area name"), "Bar");
    await userEvent.click(screen.getByRole("button", { name: "Add area" }));
    await waitFor(() =>
      expect(actions.createArea).toHaveBeenLastCalledWith({
        orgId: ORG,
        locationId: LOC,
        name: "Bar",
      }),
    );
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("refuses a blank name before any request", async () => {
    show([A]);
    await userEvent.click(screen.getByRole("button", { name: "Add area" }));
    expect(await screen.findByText(messages.en["venue.area.name.required"])).toBeTruthy();
    expect(actions.createArea).not.toHaveBeenCalled();
  });

  it("renames in a dialog", async () => {
    actions.renameArea.mockResolvedValue({ ok: true, data: undefined });
    show([A, B]);
    await userEvent.click(screen.getAllByRole("button", { name: "Rename" })[0]!);
    const dialog = screen.getByRole("dialog");
    const input = within(dialog).getByLabelText(/^Area name/);
    await userEvent.clear(input);
    await userEvent.type(input, "Patio");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(actions.renameArea).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: LOC,
        areaId: A.id,
        name: "Patio",
      }),
    );
  });

  it("says what disabling does before it does it; enabling needs no confirmation", async () => {
    actions.setAreaActive.mockResolvedValue({ ok: true, data: undefined });
    show([A, C]);
    await userEvent.click(screen.getByRole("button", { name: "Disable" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/QR codes stop working/)).toBeTruthy();
    expect(actions.setAreaActive).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Disable area" }));
    await waitFor(() =>
      expect(actions.setAreaActive).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: LOC,
        areaId: A.id,
        active: false,
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Enable" }));
    await waitFor(() =>
      expect(actions.setAreaActive).toHaveBeenLastCalledWith({
        orgId: ORG,
        locationId: LOC,
        areaId: C.id,
        active: true,
      }),
    );
  });
});
