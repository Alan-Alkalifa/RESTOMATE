// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { createTranslate } from "@/components/i18n/translate";
import type { AdminPackage } from "@/lib/actions/platform/packages/schemas";
import { FEATURE_KEYS } from "@/lib/auth/keys";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  listPackages: vi.fn(),
  updatePackage: vi.fn(),
  createPackage: vi.fn(),
  archivePackage: vi.fn(),
  setDefaultPackage: vi.fn(),
}));
const tenants = vi.hoisted(() => ({ listTenants: vi.fn() }));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), notFound: vi.fn() }));
vi.mock("@/lib/actions/platform/packages/actions", () => actions);
vi.mock("@/lib/actions/platform/tenants/actions", () => tenants);
vi.mock("next/navigation", () => ({ useRouter: () => nav, notFound: nav.notFound }));
vi.mock("@/components/i18n/server", () => ({
  getTranslate: async () => ({ t: createTranslate("en", messages.en) }),
}));

import PackagePage from "./page";

const ID = "33333333-3333-4333-8333-333333333333";
const pkg = (over: Partial<AdminPackage> = {}): AdminPackage => ({
  id: ID,
  key: "pro",
  name: "Pro",
  description: null,
  currency: "IDR",
  priceMonthly: 150000,
  priceYearly: 1500000,
  trialDays: 14,
  maxLocations: 3,
  maxStaff: null,
  maxTables: 40,
  features: Object.fromEntries(
    FEATURE_KEYS.map((k) => [k, k === "csv_export"]),
  ) as AdminPackage["features"],
  isPublic: true,
  sortOrder: 2,
  isActive: true,
  isDefault: false,
  ...over,
});

/** What the server renders for this plan: the page's async part, run by hand. */
async function server(plan: AdminPackage) {
  actions.listPackages.mockResolvedValue({ ok: true, data: { packages: [plan] } });
  tenants.listTenants.mockResolvedValue({ ok: true, data: { total: 0 } });
  const page = PackagePage({ params: Promise.resolve({ packageId: plan.id }) });
  const part = (page.props as { children: ReactElement }).children;
  return (await (part.type as (p: object) => Promise<ReactNode>)(
    part.props as object,
  )) as ReactNode;
}
const wrap = (node: ReactNode) => (
  <I18nProvider locale="en" messages={messages.en}>
    {node}
  </I18nProvider>
);
const name = () => screen.getByLabelText(/^Name/) as HTMLInputElement;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("plan editor after a save that changes a value (BUG-026)", () => {
  it("keeps Plan saved. in the live region, and shows what was stored", async () => {
    actions.updatePackage.mockResolvedValue({ ok: true, data: undefined });
    const { rerender } = render(wrap(await server(pkg())));
    await userEvent.clear(name());
    await userEvent.type(name(), "Pro Plus ");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    const status = screen.getByText("Plan saved.").closest('[role="status"]');

    rerender(wrap(await server(pkg({ name: "Pro Plus" }))));
    expect(screen.getByText("Plan saved.").closest('[role="status"]')).toBe(status);
    expect(name().value).toBe("Pro Plus");
  });
});
