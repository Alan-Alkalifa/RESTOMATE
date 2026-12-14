// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { LocationMenu, MenuData, MenuItem } from "@/lib/actions/menu/read";
import { messages } from "@/messages";
import { AvailabilityScreen } from "./availability-screen";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const actions = vi.hoisted(() => ({ setMenuOverride: vi.fn(), setMenuSoldOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({
  default: ({ href, children }: React.ComponentProps<"a">) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/actions/menu/actions", () => actions);
vi.mock("./use-menu-live", () => ({ useMenuLive: () => false }));

const ORG = "99999999-9999-4999-8999-999999999999";
const LOC = "00000001-0000-4000-8000-000000000001";
const RICE = "00000001-0000-4000-8000-000000000002";
const TEA = "00000001-0000-4000-8000-000000000003";
const BIG = "00000001-0000-4000-8000-000000000004";
const SOUP = "00000001-0000-4000-8000-000000000005";

const item = (id: string, name: string, more: Partial<MenuItem> = {}): MenuItem => ({
  id,
  categoryId: "food",
  name,
  description: null,
  price: 25000,
  taxBps: null,
  dietaryTags: [],
  imagePath: null,
  isPublished: true,
  archivedAt: null,
  sortOrder: 0,
  variants: [],
  groupIds: [],
  ...more,
});
const menu: MenuData = {
  categories: [{ id: "food", name: "Food", description: null, sortOrder: 0, isActive: true }],
  items: [
    item(RICE, "Rice"),
    item(TEA, "Tea", {
      variants: [{ id: BIG, name: "Big", price: 9000, isDefault: true, sortOrder: 0 }],
    }),
    item(SOUP, "Soup", { isPublished: false }),
  ],
  groups: [],
};
const row = (itemId: string, price: number, more = {}) => ({
  itemId,
  categoryId: "food",
  price,
  priceOverridden: false,
  isAvailable: true,
  isHidden: false,
  isSoldOut: false,
  ...more,
});
const here: LocationMenu = {
  items: [
    row(RICE, 27000, { priceOverridden: true }),
    row(TEA, 25000),
    row(SOUP, 25000, { isAvailable: false }),
  ],
  variants: [
    {
      itemId: TEA,
      variantId: BIG,
      price: 9000,
      priceOverridden: false,
      isAvailable: false,
      isHidden: true,
      isSoldOut: false,
    },
  ],
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function show(permissions: { canManage?: boolean; canSellOut?: boolean } = {}, location = here) {
  render(
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <AvailabilityScreen
          slug="demo"
          orgId={ORG}
          locations={[{ id: LOC, name: "Kemang" }]}
          locationId={LOC}
          timezone="Asia/Jakarta"
          menu={menu}
          location={location}
          canManage={permissions.canManage ?? true}
          canSellOut={permissions.canSellOut ?? true}
        />
      </I18nProvider>
    </MotionProvider>,
  );
  return userEvent.setup();
}

const button = (name: string) => screen.getByRole("button", { name });
const rowOf = (name: string) => within(screen.getByText(name, { selector: "span" }).closest("li")!);

describe("AvailabilityScreen", () => {
  it("says in words what comes from the menu and what was changed here", () => {
    show();
    expect(rowOf("Rice").getByText("Changed here")).toBeTruthy();
    expect(rowOf("Rice").getByText(/Menu: Rp/)).toBeTruthy();
    expect(rowOf("Rice").getByText("Shown, from the menu")).toBeTruthy();
    expect(rowOf("Big").getByText("Price from the menu")).toBeTruthy();
    expect(rowOf("Big").getByText("Hidden here")).toBeTruthy();
  });

  it("changes a price, then resets it to the menu", async () => {
    actions.setMenuOverride.mockResolvedValue({ ok: true });
    const user = show();
    await user.click(button("Change Rice here"));
    const price = screen.getByRole("textbox", { name: "Price here" }) as HTMLInputElement;
    expect(price.value).toBe("27000");
    await user.clear(price);
    await user.type(price, "28000");
    await user.click(button("Save for this location"));
    expect(actions.setMenuOverride).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      itemId: RICE,
      priceOverride: "28000",
      isAvailable: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(button("Change Rice here"));
    await user.click(button("Reset to the menu"));
    expect(actions.setMenuOverride).toHaveBeenLastCalledWith({
      orgId: ORG,
      locationId: LOC,
      itemId: RICE,
      priceOverride: "",
      isAvailable: true,
    });
  });

  it("keeps the input when saving fails", async () => {
    actions.setMenuOverride.mockRejectedValue(new Error("offline"));
    const user = show();
    await user.click(button("Change Tea, Big here"));
    await user.type(screen.getByRole("textbox", { name: "Price here" }), "10000");
    await user.click(button("Save for this location"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Price here" }) as HTMLInputElement).value).toBe(
      "10000",
    );
    expect(actions.setMenuOverride).toHaveBeenCalledWith(
      expect.objectContaining({ variantId: BIG, isAvailable: false }),
    );
  });

  it("saves a draft's price without hiding it here", async () => {
    actions.setMenuOverride.mockResolvedValue({ ok: true });
    const user = show();
    await user.click(button("Change Soup here"));
    await user.type(screen.getByRole("textbox", { name: "Price here" }), "26000");
    await user.click(button("Save for this location"));
    // The read says unavailable because it is a draft, not because it is hidden here.
    expect(actions.setMenuOverride).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: SOUP, priceOverride: "26000", isAvailable: true }),
    );
  });

  it("marks sold out in one press, for someone who can only sell", async () => {
    actions.setMenuSoldOut.mockResolvedValue({ ok: true });
    const user = show({ canManage: false });
    expect(screen.queryByRole("button", { name: /^Change / })).toBeNull();
    await user.click(button("Sold out today: Rice"));
    expect(actions.setMenuSoldOut).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      itemId: RICE,
      soldOut: true,
    });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("leaves a sold-out item's variants to the item", () => {
    show({}, { ...here, items: [row(TEA, 25000, { isSoldOut: true })] });
    expect(button("Sold out today: Tea").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Sold out today: Tea, Big" })).toBeNull();
  });

  it("is read-only without either permission", () => {
    show({ canManage: false, canSellOut: false });
    expect(screen.queryByRole("button", { name: /Sold out|Change/ })).toBeNull();
  });
});
