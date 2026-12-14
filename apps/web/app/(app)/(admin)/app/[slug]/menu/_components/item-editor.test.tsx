// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { MenuCategory, MenuGroup, MenuItem } from "@/lib/actions/menu/read";
import { messages } from "@/messages";
import { ItemEditor } from "./item-editor";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const actions = vi.hoisted(() => ({
  saveMenuItem: vi.fn(),
  setMenuItemImage: vi.fn(),
  removeMenuItemImage: vi.fn(),
  saveModifierGroup: vi.fn(),
  deleteModifierGroup: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({
  default: ({ href, children }: React.ComponentProps<"a">) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/actions/menu/actions", () => actions);

const ORG = "99999999-9999-4999-8999-999999999999";
const FOOD = "00000001-0000-4000-8000-000000000001";
const RICE = "00000001-0000-4000-8000-000000000002";
const SPICE = "00000001-0000-4000-8000-000000000003";
const NEW_ID = "00000001-0000-4000-8000-000000000004";

const HOT = "00000001-0000-4000-8000-000000000005";
const MILD = "00000001-0000-4000-8000-000000000006";

const categories: MenuCategory[] = [
  { id: FOOD, name: "Food", description: null, sortOrder: 0, isActive: true },
];
const groups: MenuGroup[] = [
  {
    id: SPICE,
    name: "Spice level",
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    modifiers: [
      { id: HOT, name: "Hot", priceDelta: 0, isActive: true, sortOrder: 0 },
      { id: MILD, name: "Mild", priceDelta: 0, isActive: true, sortOrder: 1 },
    ],
  },
];
const rice: MenuItem = {
  id: RICE,
  categoryId: FOOD,
  name: "Nasi Goreng",
  description: null,
  price: 25000,
  taxBps: 1150,
  dietaryTags: ["halal"],
  imagePath: null,
  isPublished: true,
  archivedAt: null,
  sortOrder: 0,
  variants: [],
  groupIds: [],
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = () => {};
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function show(item: MenuItem | null = null, options?: Parameters<typeof userEvent.setup>[0]) {
  render(
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <ItemEditor
          slug="demo"
          orgId={ORG}
          item={item}
          categoryId={FOOD}
          categories={categories}
          groups={groups}
          groupUsage={{ [SPICE]: 3 }}
          imageUrl={null}
        />
      </I18nProvider>
    </MotionProvider>,
  );
  return userEvent.setup(options);
}

const button = (name: string) => screen.getByRole("button", { name });
const box = (name: string | RegExp) => screen.getByRole("textbox", { name }) as HTMLInputElement;
const photo = () => new File(["x"], "rice.png", { type: "image/png" });

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(box("Name"), "Nasi Goreng");
  await user.type(box("Price"), "25000");
  await user.upload(screen.getByLabelText("Choose an image"), photo());
}

/** The alert can render a moment before the button takes clicks again. */
const settled = (name: string) =>
  waitFor(() => expect(button(name).getAttribute("aria-busy")).toBeNull());

/** Everything typed and chosen is still there. */
function expectKept() {
  expect(box("Name").value).toBe("Nasi Goreng");
  expect(box("Price").value).toBe("25000");
  expect(screen.getByText("rice.png")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Item image" }).getAttribute("src")).toBe("blob:preview");
  expect(router.push).not.toHaveBeenCalled();
}

describe("ItemEditor", () => {
  it("keeps all input, the image too, when the server refuses the save", async () => {
    actions.saveMenuItem.mockResolvedValue({
      ok: false,
      error: { code: "validation", fieldErrors: { categoryId: ["menu.category.not_found"] } },
    });
    const user = show();
    await fill(user);
    await user.click(button("Save item"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.en["menu.category.not_found"],
    );
    expectKept();
    expect(actions.setMenuItemImage).not.toHaveBeenCalled();
  });

  it("keeps all input when saving while offline", async () => {
    actions.saveMenuItem.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = show();
    await fill(user);
    await user.click(button("Save item"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      messages.en["menu.editor.not_saved"],
    );
    expectKept();
  });

  it("saves once, sends the image for the new item and returns to the list", async () => {
    actions.saveMenuItem.mockResolvedValue({ ok: true, data: { id: NEW_ID } });
    actions.setMenuItemImage.mockResolvedValue({ ok: true, data: { imagePath: "p" } });
    const user = show();
    await fill(user);
    await user.click(button("Save item"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/app/demo/menu"));
    expect(actions.saveMenuItem).toHaveBeenCalledTimes(1);
    expect(actions.saveMenuItem).toHaveBeenCalledWith({
      orgId: ORG,
      categoryId: FOOD,
      name: "Nasi Goreng",
      description: "",
      price: 25000,
      taxBps: null,
      dietaryTags: [],
      isPublished: false,
      variants: [],
      groupIds: [],
    });
    const data = actions.setMenuItemImage.mock.calls[0][0] as FormData;
    expect(data.get("id")).toBe(NEW_ID);
    expect((data.get("image") as File).name).toBe("rice.png");
  });

  it("updates the saved item, not a second one, when only the image failed", async () => {
    actions.saveMenuItem.mockResolvedValue({ ok: true, data: { id: NEW_ID } });
    actions.setMenuItemImage
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ ok: true, data: { imagePath: "p" } });
    const user = show();
    await fill(user);
    await user.click(button("Save item"));
    expect((await screen.findByRole("alert")).textContent).toContain(
      messages.en["menu.editor.image_failed"],
    );
    expectKept();
    await settled("Save item");
    await user.click(button("Save item"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(actions.saveMenuItem.mock.calls[1][0]).toMatchObject({ id: NEW_ID });
  });

  it("refuses a wrong or oversized image before sending anything", async () => {
    const user = show(null, { applyAccept: false });
    const input = screen.getByLabelText("Choose an image");
    await user.upload(input, new File(["x"], "a.svg", { type: "image/svg+xml" }));
    expect(screen.getByText(messages.en["menu.image.type"])).toBeTruthy();
    const big = new File([new Uint8Array(2_097_153)], "big.png", { type: "image/png" });
    await user.upload(input, big);
    expect(screen.getByText(messages.en["menu.image.too_large"])).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("requires a price instead of saving zero", async () => {
    const user = show();
    await user.type(box("Name"), "Tea");
    await user.click(button("Save item"));
    expect(screen.getByText(messages.en["menu.price.invalid"])).toBeTruthy();
    expect(actions.saveMenuItem).not.toHaveBeenCalled();
  });

  it("edits tax, tags, variants and groups into one save", async () => {
    actions.saveMenuItem.mockResolvedValue({ ok: true, data: { id: RICE } });
    const user = show(rice);
    expect(box("Tax rate").value).toBe("11.5");
    await user.click(screen.getByRole("checkbox", { name: "Spicy" }));
    await user.click(button("Add variant"));
    await user.type(box("Variant 1 name"), "Small");
    await user.type(box("Variant 1 price"), "20000");
    await user.click(button("Add variant"));
    await user.type(box("Variant 2 name"), "Large");
    await user.type(box("Variant 2 price"), "30000");
    await user.click(button("Move variant 2 up"));
    await user.selectOptions(screen.getByRole("combobox", { name: "Existing group" }), SPICE);
    await user.click(button("Attach"));
    expect(screen.getByText(/Guests choose exactly 1\./)).toBeTruthy();
    await user.click(button("Save item"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(actions.saveMenuItem).toHaveBeenCalledWith({
      orgId: ORG,
      id: RICE,
      categoryId: FOOD,
      name: "Nasi Goreng",
      description: "",
      price: 25000,
      taxBps: 1150,
      dietaryTags: ["halal", "spicy"],
      isPublished: true,
      variants: [
        { name: "Large", price: 30000, isDefault: false },
        { name: "Small", price: 20000, isDefault: true },
      ],
      groupIds: [SPICE],
    });
  });

  it("shows bad min and max before saving a new group, then attaches it", async () => {
    actions.saveModifierGroup.mockResolvedValue({ ok: true, data: { id: NEW_ID } });
    const user = show();
    await user.click(button("New group"));
    const dialog = within(screen.getByRole("dialog"));
    const min = dialog.getByRole("textbox", { name: "Fewest choices" });
    await user.clear(min);
    await user.type(min, "3");
    expect(dialog.getByRole("status").textContent).toBe(messages.en["menu.group.bounds_invalid"]);
    await user.click(dialog.getByRole("button", { name: "Create and attach" }));
    expect(actions.saveModifierGroup).not.toHaveBeenCalled();

    await user.clear(min);
    await user.type(min, "1");
    expect(dialog.getByRole("status").textContent).toBe("Guests choose exactly 1.");
    await user.type(dialog.getByRole("textbox", { name: "Group name" }), "Size");
    await user.type(dialog.getByRole("textbox", { name: "Choice 1 name" }), "Big");
    await user.click(dialog.getByRole("button", { name: "Create and attach" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(button("Detach Size")).toBeTruthy();
  });

  it("edits a shared group, keeping modifier ids and leaving out the removed ones", async () => {
    actions.saveModifierGroup.mockResolvedValue({ ok: true, data: { id: SPICE } });
    const user = show({ ...rice, groupIds: [SPICE] });
    await user.click(button("Edit group Spice level"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Used by 3 items; changes apply to all of them.")).toBeTruthy();
    const first = dialog.getByRole("textbox", { name: "Choice 1 name" });
    await user.clear(first);
    await user.type(first, "Very hot");
    await user.type(dialog.getByRole("textbox", { name: "Choice 1 extra price" }), "2000");
    await user.click(dialog.getByRole("button", { name: "Remove choice 2" }));
    await user.click(dialog.getByRole("button", { name: "Add choice" }));
    await user.type(dialog.getByRole("textbox", { name: "Choice 2 name" }), "None");
    await user.click(dialog.getByRole("button", { name: "Save group" }));
    expect(actions.saveModifierGroup).toHaveBeenCalledWith({
      orgId: ORG,
      id: SPICE,
      name: "Spice level",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [
        { id: HOT, name: "Very hot", priceDelta: "2000", isActive: true },
        { name: "None", priceDelta: "", isActive: true },
      ],
    });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("explains a group in use, and deletes one that isn't", async () => {
    actions.deleteModifierGroup.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["menu.in_use"] } },
    });
    actions.deleteModifierGroup.mockResolvedValue({ ok: true });
    const user = show({ ...rice, groupIds: [SPICE] });
    await user.click(button("Edit group Spice level"));
    await user.click(button("Delete group"));
    expect(actions.deleteModifierGroup).not.toHaveBeenCalled();
    await user.click(button("Delete group"));
    expect((await screen.findByRole("alert")).textContent).toBe(messages.en["menu.group.in_use"]);
    await settled("Delete group");
    await user.click(button("Delete group"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(actions.deleteModifierGroup).toHaveBeenLastCalledWith({ orgId: ORG, id: SPICE });
    expect(screen.queryByText("Spice level")).toBeNull();
  });
});
