// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslate } from "@/components/i18n/translate";
import { messages } from "@/messages";

const progress = vi.hoisted(() => ({ getSetupProgress: vi.fn() }));
vi.mock("@/lib/actions/onboarding/setup-progress", () => progress);
const venue = vi.hoisted(() => ({
  getOrgContext: vi.fn(),
  listLocations: vi.fn(),
  listCategoryStations: vi.fn(),
}));
vi.mock("@/lib/auth", () => venue);
vi.mock("@/lib/actions/organization/actions", () => venue);
vi.mock("@/lib/actions/venue/stations", () => venue);
vi.mock("@/components/i18n/server", () => ({
  getTranslate: async () => ({ locale: "en", t: createTranslate("en", messages.en) }),
}));
vi.mock("./setup-error", () => ({ SetupError: () => <p>setup-error</p> }));

import { SetupChecklist } from "./setup-checklist";

const ORG = "11111111-1111-4111-8111-111111111111";
const items = (invited: boolean) => [
  { key: "menu", done: false, available: false },
  { key: "tables", done: false, available: false },
  { key: "qr_codes", done: false, available: false },
  { key: "invite_staff", done: invited, available: true },
  { key: "test_order", done: false, available: false },
];
const show = async () => render(await SetupChecklist({ orgId: ORG, slug: "warung" }));

const member = (...permissions: string[]) => ({
  ok: true,
  ctx: { permissions: new Set(permissions) },
});
const route = (stationId: string | null, routedStationId: string | null = null) => ({
  categoryId: "c",
  stationId,
  routedStationId,
});

beforeEach(() => {
  vi.clearAllMocks();
  venue.getOrgContext.mockResolvedValue(member("menu.manage"));
  venue.listLocations.mockResolvedValue({ ok: true, data: { locations: [] } });
});
afterEach(cleanup);

describe("setup checklist", () => {
  it("lists the items with real progress and a link for the one that can be done", async () => {
    progress.getSetupProgress.mockResolvedValue({
      ok: true,
      data: { items: items(false), complete: false },
    });
    await show();
    expect(screen.getByText("0 of 5 done")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
    expect(screen.getAllByText(messages.en["setup.coming_soon"])).toHaveLength(4);
    expect(
      screen
        .getByRole("link", { name: messages.en["setup.item.invite_staff.action"] })
        .getAttribute("href"),
    ).toBe("/app/warung/staff");
  });

  it("follows the data: a done item is ticked and has no action", async () => {
    progress.getSetupProgress.mockResolvedValue({
      ok: true,
      data: { items: items(true), complete: false },
    });
    await show();
    expect(screen.getByText("1 of 5 done")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("hides when everything is done", async () => {
    progress.getSetupProgress.mockResolvedValue({
      ok: true,
      data: { items: items(true), complete: true },
    });
    expect(await SetupChecklist({ orgId: ORG, slug: "warung" })).toBeNull();
  });

  it("shows nothing to a member without staff.manage", async () => {
    progress.getSetupProgress.mockResolvedValue({ ok: false, error: { code: "forbidden" } });
    expect(await SetupChecklist({ orgId: ORG, slug: "warung" })).toBeNull();
  });

  it("shows an error with a retry when the list can't be read", async () => {
    progress.getSetupProgress.mockResolvedValue({ ok: false, error: { code: "unavailable" } });
    await show();
    expect(screen.getByText("setup-error")).toBeTruthy();
  });

  describe("categories on the default station", () => {
    const two = {
      ok: true,
      data: {
        locations: [
          { id: "l1", name: "Central" },
          { id: "l2", name: "Harbor" },
        ],
      },
    };
    beforeEach(() => {
      progress.getSetupProgress.mockResolvedValue({
        ok: true,
        data: { items: items(true), complete: false },
      });
      venue.listLocations.mockResolvedValue(two);
      venue.listCategoryStations.mockImplementation(async ({ locationId }) => ({
        ok: true,
        data: {
          categories:
            locationId === "l1"
              ? [route("kitchen"), route("kitchen"), route("bar", "bar")]
              : [route(null)],
        },
      }));
    });

    it("counts them per location and links to the stations page, leaving out zero", async () => {
      await show();
      const link = screen.getByRole("link", { name: /go to the default station/ });
      expect(link.textContent).toBe("Central: 2 categories go to the default station");
      expect(link.getAttribute("href")).toBe("/app/warung/venue/stations?location=l1");
    });

    it("is only for menu.manage", async () => {
      venue.getOrgContext.mockResolvedValue(member("staff.manage"));
      await show();
      expect(screen.queryByRole("link")).toBeNull();
      expect(venue.listCategoryStations).not.toHaveBeenCalled();
    });
  });
});
