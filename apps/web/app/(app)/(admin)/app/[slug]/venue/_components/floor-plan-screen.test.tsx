// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { Area, FloorTable } from "@/lib/actions/venue/read";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  createTable: vi.fn(),
  updateTable: vi.fn(),
  saveTablePositions: vi.fn(),
  setTableActive: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/actions/venue/actions", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/app/demo/venue/floor",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { FloorPlanScreen } from "./floor-plan-screen";

const ORG = "99999999-9999-4999-8999-999999999999";
const LOC = "88888888-8888-4888-8888-888888888888";
const AREA1 = "00000001-0000-4000-8000-000000000001";
const AREA2 = "00000002-0000-4000-8000-000000000002";
const areas: Area[] = [
  { id: AREA1, name: "Indoor", sortOrder: 1, isActive: true },
  { id: AREA2, name: "Terrace", sortOrder: 2, isActive: true },
];
const T1 = "10000001-0000-4000-8000-000000000001";
const T2 = "10000002-0000-4000-8000-000000000002";
const table = (id: string, label: string, over: Partial<FloorTable> = {}): FloorTable => ({
  id,
  areaId: AREA1,
  label,
  capacity: 4,
  x: 200,
  y: 300,
  shape: "square",
  rotation: 0,
  isActive: true,
  ...over,
});
const tables = [table(T1, "T1"), table(T2, "T10", { x: 600, y: 300 })];

const show = (list = tables, over: Record<string, unknown> = {}) =>
  render(
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <FloorPlanScreen
          slug="demo"
          orgId={ORG}
          locationId={LOC}
          locationName="Pusat"
          locations={[{ id: LOC, name: "Pusat" }]}
          areas={areas}
          tables={list}
          canManage
          maxTables={5}
          {...over}
        />
      </I18nProvider>
    </MotionProvider>,
  );

const tableEl = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label},`) });

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("floor plan", () => {
  it("places tables on the grid for the chosen area, in natural order", () => {
    show();
    expect(tableEl("T1").style.left).toBe("20%");
    expect(tableEl("T10").style.left).toBe("60%");
    expect(screen.getByText("All changes saved")).toBeTruthy();
  });

  it("shows only the chosen area's tables, and an empty state for an area with none", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Terrace" }));
    expect(screen.queryByRole("button", { name: /^T1,/ })).toBeNull();
    expect(screen.getByText("No tables in Terrace yet")).toBeTruthy();
  });

  it("asks for an area first when there are none", () => {
    show([], { areas: [] });
    expect(screen.getByText(messages.en["venue.floor.no_areas.title"])).toBeTruthy();
  });

  it("nudges with the arrow keys (10 units, Shift 50), announces it, and counts the change", async () => {
    show();
    tableEl("T1").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(tableEl("T1").style.left).toBe("21%");
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(tableEl("T1").style.top).toBe("35%");
    expect(screen.getByText("1 unsaved changes")).toBeTruthy();
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "T1 moved to column 210, row 350."),
    ).toBe(true);
  });

  it("a run of arrow presses is one undo step; undo and redo walk the history", async () => {
    show();
    tableEl("T1").focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(tableEl("T1").style.left).toBe("23%");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(tableEl("T1").style.left).toBe("20%");
    expect(screen.getByText("All changes saved")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(tableEl("T1").style.left).toBe("23%");
  });

  it("turns and reshapes the selected table, then saves every field of what changed", async () => {
    actions.saveTablePositions.mockResolvedValue({ ok: true, data: undefined });
    show();
    await userEvent.click(tableEl("T1"));
    await userEvent.click(screen.getByRole("button", { name: "Turn 90°" }));
    await userEvent.click(screen.getByRole("button", { name: "Round" }));
    await userEvent.click(screen.getByRole("button", { name: "Save layout" }));
    await waitFor(() =>
      expect(actions.saveTablePositions).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: LOC,
        areaId: AREA1,
        positions: [{ tableId: T1, x: 200, y: 300, shape: "round", rotation: 90 }],
      }),
    );
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("a failed save keeps the layout, says so, and retries", async () => {
    actions.saveTablePositions.mockRejectedValueOnce(new Error("offline"));
    show();
    tableEl("T1").focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(screen.getByRole("button", { name: "Save layout" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(messages.en["error.unavailable"]);
    expect(tableEl("T1").style.left).toBe("21%"); // the move is still there
    actions.saveTablePositions.mockResolvedValueOnce({ ok: true, data: undefined });
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(actions.saveTablePositions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("a refused save (stale plan) keeps the layout and refreshes", async () => {
    actions.saveTablePositions.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["venue.table.position.stale"] } },
    });
    show();
    tableEl("T1").focus();
    await userEvent.keyboard("{ArrowLeft}");
    await userEvent.click(screen.getByRole("button", { name: "Save layout" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      messages.en["venue.table.position.stale"],
    );
    expect(tableEl("T1").style.left).toBe("19%");
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("adds a table and refreshes", async () => {
    actions.createTable.mockResolvedValue({ ok: true, data: { tableId: "x" } });
    show();
    await userEvent.click(screen.getAllByRole("button", { name: "Add table" })[0]!);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Table label/), "T3");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add table" }));
    await waitFor(() => expect(actions.createTable).toHaveBeenCalled());
    expect(actions.createTable.mock.calls[0]![0]).toMatchObject({
      orgId: ORG,
      locationId: LOC,
      areaId: AREA1,
      label: "T3",
      capacity: "4",
      shape: "square",
      rotation: 0,
    });
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  const add = async (label: string) => {
    await userEvent.click(screen.getAllByRole("button", { name: "Add table" })[0]!);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Table label/), label);
    await userEvent.click(within(dialog).getByRole("button", { name: "Add table" }));
  };
  const spot = (call: number) => {
    const { x, y } = actions.createTable.mock.calls[call]![0];
    return { x, y };
  };

  it("does not put a second table on one added before the plan was read again (BUG-027)", async () => {
    actions.createTable.mockResolvedValue({ ok: true, data: { tableId: "new" } });
    show([]);
    await add("T1");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await add("T2");
    await waitFor(() => expect(actions.createTable).toHaveBeenCalledTimes(2));
    expect(spot(1)).not.toEqual(spot(0));
  });

  it("keeps the place of a table still being saved (BUG-027)", async () => {
    const answers: (() => void)[] = [];
    actions.createTable.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(() => resolve({ ok: true, data: { tableId: "new" } }));
        }),
    );
    show([]);
    await add("T1");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await add("T2");
    await waitFor(() => expect(actions.createTable).toHaveBeenCalledTimes(2));
    expect(spot(1)).not.toEqual(spot(0));
    answers.forEach((answer) => answer()); // React holds later saves back while one is unanswered
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("frees the place when the server refuses the table", async () => {
    actions.createTable.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { label: ["venue.table.label.taken"] } },
    });
    show([]);
    await add("T1");
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText(messages.en["venue.table.label.taken"]);
    // The button takes clicks again once the first answer has settled.
    const submit = within(dialog).getByRole("button", { name: "Add table" });
    await waitFor(() => expect(submit.getAttribute("aria-busy")).toBeNull());
    await userEvent.click(within(dialog).getByRole("button", { name: "Add table" }));
    await waitFor(() => expect(actions.createTable).toHaveBeenCalledTimes(2));
    expect(spot(1)).toEqual(spot(0));
  });

  it("shows the upgrade state when the plan has no more tables", async () => {
    actions.createTable.mockResolvedValue({
      ok: false,
      error: { code: "feature_unavailable", fieldErrors: { form: ["venue.table.limit"] } },
    });
    show();
    await userEvent.click(screen.getAllByRole("button", { name: "Add table" })[0]!);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Table label/), "T3");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add table" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      messages.en["venue.table.limit"],
    );
    expect(screen.getAllByRole("status").some((s) => s.textContent?.includes("5 tables"))).toBe(
      true,
    );
  });

  it("keeps the label the user typed when the server says it is taken", async () => {
    actions.createTable.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { label: ["venue.table.label.taken"] } },
    });
    show();
    await userEvent.click(screen.getAllByRole("button", { name: "Add table" })[0]!);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Table label/), "T1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add table" }));
    expect(await within(dialog).findByText(messages.en["venue.table.label.taken"])).toBeTruthy();
    expect((within(dialog).getByLabelText(/^Table label/) as HTMLInputElement).value).toBe("T1");
  });

  it("is read-only without tables.manage: no toolbar, and arrow keys move nothing", async () => {
    show(tables, { canManage: false });
    expect(screen.queryByRole("button", { name: "Save layout" })).toBeNull();
    tableEl("T1").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(tableEl("T1").style.left).toBe("20%");
  });

  it("deactivates a table after confirming", async () => {
    actions.setTableActive.mockResolvedValue({ ok: true, data: undefined });
    show();
    await userEvent.click(tableEl("T1"));
    await userEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Deactivate table" }));
    await waitFor(() =>
      expect(actions.setTableActive).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: LOC,
        tableId: T1,
        active: false,
      }),
    );
  });
});
