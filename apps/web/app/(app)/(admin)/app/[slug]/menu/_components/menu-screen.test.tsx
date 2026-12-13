// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { MenuData, MenuItem } from "@/lib/actions/menu/read";
import type { MenuChange } from "@/lib/supabase/menu-realtime";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  reorderMenu: vi.fn(),
  setMenuItemPublished: vi.fn(),
  setMenuItemArchived: vi.fn(),
  saveCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
const live = vi.hoisted(() => ({
  change: undefined as ((change: MenuChange) => void) | undefined,
  status: undefined as ((status: "connected" | "reconnecting" | "error") => void) | undefined,
  unsubscribe: vi.fn(),
}));
vi.mock("@/lib/actions/menu/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} aria-label={rest["aria-label"]}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/supabase/browser", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/menu-realtime", () => ({
  subscribeToMenu: async (
    _client: unknown,
    _location: string,
    onChange: NonNullable<typeof live.change>,
    onStatus: NonNullable<typeof live.status>,
  ) => {
    live.change = onChange;
    live.status = onStatus;
    return { unsubscribe: live.unsubscribe };
  },
}));

import { MenuScreen } from "./menu-screen";

const ORG = "99999999-9999-4999-8999-999999999999";
const FOOD = "00000001-0000-4000-8000-000000000001";
const item = (id: string, name: string, over: Partial<MenuItem> = {}): MenuItem => ({
  id,
  categoryId: FOOD,
  name,
  description: null,
  imagePath: null,
  price: 25000,
  taxBps: null,
  dietaryTags: [],
  isPublished: true,
  archivedAt: null,
  sortOrder: 0,
  variants: [],
  groupIds: [],
  ...over,
});
const menu: MenuData = {
  categories: [
    { id: FOOD, name: "Food", description: null, isActive: true, sortOrder: 0 },
    { id: "c2", name: "Drinks", description: null, isActive: false, sortOrder: 1 },
  ],
  items: [
    item("i1", "Nasi Goreng", { dietaryTags: ["spicy"] }),
    item("i2", "Mie Goreng", { sortOrder: 1, isPublished: false }),
    item("i3", "Es Teh", { categoryId: "c2", price: 8000 }),
  ],
  groups: [],
};

const show = (data = menu, canManage = true) =>
  render(
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <MenuScreen
          slug="demo"
          orgId={ORG}
          locationId="loc"
          menu={data}
          images={{}}
          canManage={canManage}
        />
      </I18nProvider>
    </MotionProvider>,
  );

/** The names of a category's items, top to bottom. */
const rows = (category: string) =>
  within(screen.getByRole("list", { name: `Items of ${category}` }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector("span.font-medium")?.textContent);
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  for (const action of Object.values(actions)) action.mockResolvedValue({ ok: true });
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("MenuScreen", () => {
  it("reorders items from the keyboard, saves the category's whole list and keeps focus", async () => {
    const user = userEvent.setup();
    show();
    button("Move Nasi Goreng down").focus();
    await user.keyboard("{Enter}");

    expect(rows("Food")).toEqual(["Mie Goreng", "Nasi Goreng"]);
    expect(actions.reorderMenu).toHaveBeenCalledWith({
      orgId: ORG,
      kind: "items",
      ids: ["i2", "i1"],
    });
    expect(screen.getByText("Nasi Goreng moved to position 2 of 2.")).toBeTruthy();
    // Now last, so "down" is disabled and focus goes to "up".
    await waitFor(() => expect(document.activeElement).toBe(button("Move Nasi Goreng up")));
  });

  it("reorders items by dragging the grip, saving once on release", () => {
    show();
    const target = screen.getByText("Mie Goreng").closest("li")!;
    document.elementFromPoint = () => target;
    fireEvent.pointerDown(screen.getByTitle("Drag to move Nasi Goreng"));
    fireEvent.pointerMove(window, { clientX: 10, clientY: 200 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 201 });
    expect(rows("Food")).toEqual(["Mie Goreng", "Nasi Goreng"]);
    expect(actions.reorderMenu).not.toHaveBeenCalled();
    fireEvent.pointerUp(window);
    expect(actions.reorderMenu).toHaveBeenCalledTimes(1);
    expect(actions.reorderMenu).toHaveBeenCalledWith({
      orgId: ORG,
      kind: "items",
      ids: ["i2", "i1"],
    });
  });

  it("reorders categories from the keyboard", async () => {
    const user = userEvent.setup();
    show();
    button("Move Drinks up").focus();
    await user.keyboard("{Enter}");
    expect(actions.reorderMenu).toHaveBeenCalledWith({
      orgId: ORG,
      kind: "categories",
      ids: ["c2", FOOD],
    });
    expect(screen.getAllByRole("heading", { level: 2 })[0].textContent).toContain("Drinks");
  });

  it("puts the server's order back when saving is refused", async () => {
    actions.reorderMenu.mockResolvedValue({ ok: false, error: { code: "unavailable" } });
    const user = userEvent.setup();
    show();
    await user.click(button("Move Nasi Goreng down"));
    await waitFor(() => expect(rows("Food")).toEqual(["Nasi Goreng", "Mie Goreng"]));
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("searches by name and tag, and can't reorder a part of the list", async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "spicy");
    await waitFor(() => expect(screen.queryByText("Es Teh")).toBeNull());
    expect(rows("Food")).toEqual(["Nasi Goreng"]);
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  });

  it("folds a category, and a search opens it to show what it found", async () => {
    const user = userEvent.setup();
    show();
    const toggle = screen.getByRole("button", { name: /^Food/ });
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Nasi Goreng")).toBeNull();
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "nasi");
    expect(await screen.findByText("Nasi Goreng")).toBeTruthy();
  });

  it("starts a long menu folded to its first category", () => {
    const many = Array.from({ length: 61 }, (_, i) =>
      item(`x${i}`, `Dish ${i}`, { categoryId: i < 30 ? FOOD : "c2" }),
    );
    show({ ...menu, items: many });
    expect(screen.getByText("Dish 0")).toBeTruthy();
    expect(screen.queryByText("Dish 40")).toBeNull();
  });

  it("publishes a draft", async () => {
    const user = userEvent.setup();
    show();
    await user.click(button("Publish Mie Goreng"));
    expect(actions.setMenuItemPublished).toHaveBeenCalledWith({
      orgId: ORG,
      id: "i2",
      published: true,
    });
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("asks before archiving", async () => {
    const user = userEvent.setup();
    show();
    await user.click(button("Archive Es Teh"));
    expect(actions.setMenuItemArchived).not.toHaveBeenCalled();
    await user.click(button("Archive item"));
    expect(actions.setMenuItemArchived).toHaveBeenCalledWith({
      orgId: ORG,
      id: "i3",
      archived: true,
    });
  });

  it("adds the first category from the empty menu, checking the name first", async () => {
    actions.saveCategory.mockResolvedValue({ ok: true, data: { id: "c9" } });
    const user = userEvent.setup();
    show({ categories: [], items: [], groups: [] });
    await user.click(button("Add your first category"));
    await user.click(button("Save category"));
    expect(screen.getByText(messages.en["menu.name.required"])).toBeTruthy();
    expect(actions.saveCategory).not.toHaveBeenCalled();

    await user.type(screen.getByRole("textbox", { name: "Name" }), "Food");
    await user.type(screen.getByRole("textbox", { name: "Description" }), "Mains");
    await user.click(button("Save category"));
    expect(actions.saveCategory).toHaveBeenCalledWith({
      orgId: ORG,
      name: "Food",
      description: "Mains",
      isActive: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("renames and hides a category, keeping the input when saving fails", async () => {
    actions.saveCategory.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    show();
    await user.click(button("Edit category Food"));
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    await user.clear(name);
    await user.type(name, "Meals");
    await user.click(screen.getByRole("checkbox", { name: "Active" }));
    await user.click(button("Save category"));
    expect(actions.saveCategory).toHaveBeenCalledWith({
      orgId: ORG,
      id: FOOD,
      name: "Meals",
      description: "",
      isActive: false,
    });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(name.value).toBe("Meals");
  });

  it("asks before deleting and explains a category that still has items", async () => {
    actions.deleteCategory.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["menu.in_use"] } },
    });
    const user = userEvent.setup();
    show();
    await user.click(button("Edit category Food"));
    await user.click(button("Delete category"));
    expect(actions.deleteCategory).not.toHaveBeenCalled();
    await user.click(button("Delete category"));
    expect(actions.deleteCategory).toHaveBeenCalledWith({ orgId: ORG, id: FOOD });
    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.en["menu.category.in_use"],
    );
  });

  it("links to the editor to add and edit", () => {
    show();
    const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("Add item")).toBe("/app/demo/menu/items/new");
    expect(href("Edit Es Teh")).toBe("/app/demo/menu/items/i3");
  });

  it("is read-only without menu.manage", () => {
    show(menu, false);
    expect(
      screen.queryByRole("button", { name: /^(Add|Edit|Move|Publish|Unpublish|Archive) / }),
    ).toBeNull();
  });

  it("reads again once per burst of changes, and says when it is reconnecting", async () => {
    // Wait for this screen's own channel, not one an earlier test left behind.
    live.change = undefined;
    const view = show();
    await waitFor(() => expect(live.change).toBeDefined());
    act(() => {
      live.change?.({ kind: "item", id: "i1" });
      live.change?.({ kind: "item", id: "i2" });
      live.status?.("reconnecting");
    });
    expect(screen.getByText(/^Reconnecting/)).toBeTruthy();
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1));
    view.unmount();
    await waitFor(() => expect(live.unsubscribe).toHaveBeenCalled());
  });
});
