// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslate } from "@/components/i18n/translate";
import { messages } from "@/messages";

const progress = vi.hoisted(() => ({ getSetupProgress: vi.fn() }));
vi.mock("@/lib/actions/onboarding/setup-progress", () => progress);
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

beforeEach(() => vi.clearAllMocks());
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
});
