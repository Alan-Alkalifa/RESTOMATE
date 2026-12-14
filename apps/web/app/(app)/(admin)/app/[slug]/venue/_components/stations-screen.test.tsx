// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { Station } from "@/lib/actions/venue/read";
import { messages } from "@/messages";
import { StationsScreen } from "./stations-screen";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const actions = vi.hoisted(() => ({
  createStation: vi.fn(),
  renameStation: vi.fn(),
  reorderStations: vi.fn(),
  setCategoryStation: vi.fn(),
  setDefaultStation: vi.fn(),
  setStationActive: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/app/demo/venue/stations",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: React.ComponentProps<"a">) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/actions/venue/stations", () => actions);

const ORG = "99999999-9999-4999-8999-999999999999";
const LOC = "00000001-0000-4000-8000-000000000001";
const KITCHEN = "00000001-0000-4000-8000-000000000002";
const BAR = "00000001-0000-4000-8000-000000000003";
const FOOD = "00000001-0000-4000-8000-000000000004";
const DRINKS = "00000001-0000-4000-8000-000000000005";

const stations: Station[] = [
  { id: KITCHEN, name: "Kitchen", sortOrder: 0, isDefault: true, isActive: true },
  { id: BAR, name: "Bar", sortOrder: 1, isDefault: false, isActive: true },
];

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
  for (const action of Object.values(actions)) action.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

function tree(list: Station[], canManage = true) {
  return (
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <StationsScreen
          slug="demo"
          orgId={ORG}
          locationId={LOC}
          locationName="Kemang"
          locations={[{ id: LOC, name: "Kemang" }]}
          stations={list}
          routes={[
            { categoryId: FOOD, stationId: KITCHEN, routedStationId: null },
            { categoryId: DRINKS, stationId: BAR, routedStationId: BAR },
          ]}
          categories={[
            { id: FOOD, name: "Food" },
            { id: DRINKS, name: "Drinks" },
          ]}
          canManage={canManage}
        />
      </I18nProvider>
    </MotionProvider>
  );
}

function show({ list = stations, canManage = true } = {}) {
  render(tree(list, canManage));
  return userEvent.setup();
}

const button = (name: string) => screen.getByRole("button", { name });
const select = (name: string) =>
  screen.getByRole("combobox", { name: `Station for ${name}` }) as HTMLSelectElement;

describe("StationsScreen", () => {
  it("keeps one add form however often the list is re-read (BUG-025)", () => {
    const error = vi.spyOn(console, "error");
    const view = render(tree(stations));
    const [kitchen, bar] = stations as [Station, Station];
    const grill = { ...bar, id: FOOD, name: "Grill", sortOrder: 2 };
    view.rerender(tree([kitchen, bar, grill])); // added
    view.rerender(tree([kitchen, { ...bar, name: "Drinks bar" }, grill])); // renamed
    view.rerender(tree([kitchen, grill, { ...bar, name: "Drinks bar" }])); // moved
    expect(screen.getAllByRole("button", { name: "Add station" })).toHaveLength(1);
    expect(error.mock.calls.flat().join(" ")).not.toContain("same key");
    error.mockRestore();
  });

  it("flags the categories that use the default, and counts them", () => {
    show();
    expect(screen.getByText("Unassigned: goes to Kitchen")).toBeTruthy();
    expect(screen.getByText("1 unassigned")).toBeTruthy();
    expect(select("Food").value).toBe("");
    expect(select("Drinks").value).toBe(BAR);
  });

  it("says where a deactivated station's categories are going", () => {
    show({ list: [stations[0], { ...stations[1], isActive: false }] });
    expect(screen.getByText("Goes to Kitchen while Bar is off")).toBeTruthy();
    expect(select("Drinks").value).toBe(BAR);
  });

  it("assigns a category and clears it again", async () => {
    const user = show();
    await user.selectOptions(select("Food"), BAR);
    expect(actions.setCategoryStation).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      categoryId: FOOD,
      stationId: BAR,
    });
    await user.selectOptions(select("Drinks"), "");
    expect(actions.setCategoryStation).toHaveBeenLastCalledWith(
      expect.objectContaining({ categoryId: DRINKS, stationId: null }),
    );
  });

  it("explains where the categories go before deactivating", async () => {
    const user = show();
    await user.click(button("Deactivate Bar"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/the categories assigned to it \(1\) go to Kitchen/)).toBeTruthy();
    expect(dialog.getByText("Drinks")).toBeTruthy();
    expect(actions.setStationActive).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Deactivate station" }));
    expect(actions.setStationActive).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      stationId: BAR,
      active: false,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never offers to deactivate the default, and changes it in one press", async () => {
    const user = show();
    expect(screen.queryByRole("button", { name: "Deactivate Kitchen" })).toBeNull();
    await user.click(button("Make Bar the default"));
    expect(actions.setDefaultStation).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      stationId: BAR,
    });
  });

  it("checks a new name before sending and reorders from the keyboard", async () => {
    const user = show();
    await user.click(button("Add station"));
    expect(screen.getByText(messages.en["venue.station.name.required"])).toBeTruthy();
    expect(actions.createStation).not.toHaveBeenCalled();
    await user.click(button("Move Bar up"));
    expect(actions.reorderStations).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      stationIds: [BAR, KITCHEN],
    });
  });

  it("offers to create one when there is no station", () => {
    show({ list: [] });
    expect(screen.getByText(messages.en["venue.stations.empty.title"])).toBeTruthy();
    expect(screen.getAllByText("No station yet")).toHaveLength(2);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("is read-only without the permission", () => {
    show({ canManage: false });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
