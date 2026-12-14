// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import type { MenuItem } from "@/lib/actions/menu/read";
import { messages } from "@/messages";
import { FreshOnReturn } from "../../venue/_components/fresh-on-return";

const actions = vi.hoisted(() => ({
  saveMenuItem: vi.fn(),
  setMenuItemImage: vi.fn(),
  removeMenuItemImage: vi.fn(),
  saveModifierGroup: vi.fn(),
  deleteModifierGroup: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/actions/menu/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

import { ItemEditor } from "./item-editor";

const ID = "11111111-1111-4111-8111-111111111111";
const CATEGORY = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Food",
  description: null,
  isActive: true,
  sortOrder: 1,
};
const soto = (price: number): MenuItem =>
  ({
    id: ID,
    categoryId: CATEGORY.id,
    name: "Soto",
    description: null,
    imagePath: null,
    price,
    taxBps: null,
    dietaryTags: [],
    isPublished: true,
    archivedAt: null,
    sortOrder: 1,
    variants: [],
    groupIds: [],
  }) as MenuItem;

/** The page as Next keeps it: hidden while another route shows, and re-read by `refresh`. */
function Page({ first, next }: { first: MenuItem | null; next: MenuItem | null }) {
  const [shown, setShown] = useState(true);
  const [item, setItem] = useState(first);
  nav.refresh.mockImplementation(() => setItem(next));
  return (
    <I18nProvider locale="en" messages={messages.en}>
      <button onClick={() => setShown((s) => !s)}>navigate</button>
      <Activity mode={shown ? "visible" : "hidden"}>
        <FreshOnReturn fallback={<p>loading</p>}>
          <ItemEditor
            key={item?.id ?? "new"}
            slug="demo"
            orgId="99999999-9999-4999-8999-999999999999"
            item={item}
            categoryId={CATEGORY.id}
            categories={[CATEGORY]}
            groups={[]}
            groupUsage={{}}
            imageUrl={null}
          />
        </FreshOnReturn>
      </Activity>
    </I18nProvider>
  );
}

const field = (name: RegExp) => screen.getByRole("textbox", { name }) as HTMLInputElement;
const save = () => userEvent.click(screen.getByRole("button", { name: "Save item" }));
/** Leave the page and come back to it. */
async function revisit() {
  await userEvent.click(screen.getByRole("button", { name: "navigate" }));
  await userEvent.click(screen.getByRole("button", { name: "navigate" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.saveMenuItem.mockResolvedValue({ ok: true, data: { id: ID } });
});

describe("item editor on a later visit (BUG-020)", () => {
  it("a new item starts empty and is saved without the earlier item's id", async () => {
    render(<Page first={null} next={null} />);
    await userEvent.type(field(/^Name/), "Soto");
    await userEvent.type(field(/^Price/), "20000");
    await save();
    await waitFor(() => expect(actions.saveMenuItem).toHaveBeenCalledTimes(1));

    await revisit();
    expect(field(/^Name/).value).toBe("");
    expect(field(/^Price/).value).toBe("");

    await userEvent.type(field(/^Name/), "Rawon");
    await userEvent.type(field(/^Price/), "25000");
    await save();
    await waitFor(() => expect(actions.saveMenuItem).toHaveBeenCalledTimes(2));
    expect(actions.saveMenuItem.mock.lastCall![0].id).toBeUndefined();
  });

  it("an existing item shows, and saves, what the server has now", async () => {
    render(<Page first={soto(20000)} next={soto(55000)} />);
    expect(field(/^Price/).value).toBe("20000");

    await revisit();
    expect(nav.refresh).toHaveBeenCalled();
    expect(field(/^Price/).value).toBe("55000");
    await save();
    await waitFor(() => expect(actions.saveMenuItem).toHaveBeenCalled());
    expect(actions.saveMenuItem.mock.lastCall![0]).toMatchObject({ id: ID, price: 55000 });
  });
});

describe("a list screen on a later visit (BUG-020)", () => {
  it("keeps its state, and reads the page again before it can be used", async () => {
    function Screen() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button onClick={() => setShown((s) => !s)}>navigate</button>
          <Activity mode={shown ? "visible" : "hidden"}>
            <FreshOnReturn>
              <input aria-label="filter" />
            </FreshOnReturn>
          </Activity>
        </>
      );
    }
    render(<Screen />);
    await userEvent.type(screen.getByLabelText("filter"), "soto");
    expect(nav.refresh).not.toHaveBeenCalled();
    await revisit();
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("filter") as HTMLInputElement).value).toBe("soto");
    expect(screen.getByLabelText("filter").closest("[inert]")).toBeNull();
  });
});
