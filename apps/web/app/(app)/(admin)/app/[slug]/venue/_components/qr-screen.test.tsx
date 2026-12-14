// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { Area } from "@/lib/actions/venue/read";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({ rotateTableQr: vi.fn() }));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/actions/venue/actions", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/app/demo/venue/qr",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { QrScreen, type QrCode } from "./qr-screen";

const ORG = "99999999-9999-4999-8999-999999999999";
const LOC = "88888888-8888-4888-8888-888888888888";
const AREA1 = "00000001-0000-4000-8000-000000000001";
const AREA2 = "00000002-0000-4000-8000-000000000002";
const areas: Area[] = [
  { id: AREA1, name: "Indoor", sortOrder: 1, isActive: true },
  { id: AREA2, name: "Terrace", sortOrder: 2, isActive: false },
];
const code = (n: number, areaId = AREA1, token = "a"): QrCode => ({
  tableId: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  areaId,
  label: `T${n}`,
  url: `https://demo.example.com/t/${token}${n}`,
});

const view = (codes: QrCode[]) => (
  <MotionProvider>
    <I18nProvider locale="en" messages={messages.en}>
      <QrScreen
        slug="demo"
        orgId={ORG}
        restaurant="Warung Demo"
        locationId={LOC}
        locationName="Pusat"
        locations={[{ id: LOC, name: "Pusat" }]}
        areas={areas}
        codes={codes}
      />
    </I18nProvider>
  </MotionProvider>
);

const print = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  window.print = print;
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("QrScreen", () => {
  it("shows a code per table in natural order and says when its area is disabled", () => {
    render(view([code(10, AREA2), code(2)]));
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "T2",
      "T10",
    ]);
    expect(screen.getByRole("img", { name: "QR code of table T2" })).toBeTruthy();
    expect(screen.getByText("Area disabled: code doesn't work")).toBeTruthy();
  });

  it("offers the floor plan when there is no table", () => {
    render(view([]));
    expect(screen.getByText("No tables to make codes for")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Print/ })).toBeNull();
  });

  it("prints the sheet of the chosen area, 12 codes to a page", async () => {
    const user = userEvent.setup();
    render(view([...Array.from({ length: 13 }, (_, i) => code(i + 1)), code(20, AREA2)]));
    await user.selectOptions(screen.getByRole("combobox", { name: "Area" }), AREA1);
    await user.click(screen.getByRole("button", { name: "Print A4 sheet (13)" }));

    expect(print).toHaveBeenCalledTimes(1);
    const pages = screen.getAllByTestId("sheet-page");
    expect(pages.map((p) => p.querySelectorAll("figure").length)).toEqual([12, 1]);
    // Beside the app, so print CSS can hide everything else.
    expect(pages[0].closest(".print-root")?.parentElement).toBe(document.body);

    await user.click(screen.getByRole("button", { name: "Print A4 sheet (13)" }));
    expect(print).toHaveBeenCalledTimes(2);
  });

  it("prints one tent per table with the restaurant and the label on both faces", async () => {
    const user = userEvent.setup();
    render(view([code(1), code(2)]));
    await user.click(screen.getByRole("button", { name: "Print table tents" }));

    const pages = screen.getAllByTestId("tent-page");
    expect(pages).toHaveLength(2);
    expect(within(pages[0]).getAllByText("Warung Demo")).toHaveLength(2);
    expect(within(pages[0]).getAllByText("T1")).toHaveLength(2);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("confirms before regenerating, then shows and prints the new code", async () => {
    actions.rotateTableQr.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    const before = code(1);
    const { rerender } = render(view([before]));

    await user.click(screen.getByRole("button", { name: "Regenerate the code of table T1" }));
    expect(screen.getByText(/stops working at once/)).toBeTruthy();
    expect(actions.rotateTableQr).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Regenerate code" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(actions.rotateTableQr).toHaveBeenCalledWith({
      orgId: ORG,
      locationId: LOC,
      tableId: before.tableId,
    });
    // Until the page brings the new URL, the old code can't be printed as the new one.
    const tent = screen.getByRole("button", { name: "Print table tent" });
    expect((tent as HTMLButtonElement).disabled).toBe(true);

    rerender(view([code(1, AREA1, "b")]));
    expect((tent as HTMLButtonElement).disabled).toBe(false);
    await user.click(tent);
    expect(screen.getAllByTestId("tent-page")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the old code and says why when regenerating fails", async () => {
    actions.rotateTableQr.mockResolvedValue({ ok: false, error: { code: "unavailable" } });
    const user = userEvent.setup();
    render(view([code(1)]));
    await user.click(screen.getByRole("button", { name: "Regenerate the code of table T1" }));
    await user.click(screen.getByRole("button", { name: "Regenerate code" }));
    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    expect(nav.refresh).not.toHaveBeenCalled();
  });
});
