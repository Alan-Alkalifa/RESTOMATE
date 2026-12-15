// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { createTranslate } from "@/components/i18n/translate";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  getPlatformSettings: vi.fn(),
  setSignupEnabled: vi.fn(),
  setMaintenanceBanner: vi.fn(),
  setDefaultCurrencies: vi.fn(),
  setTaxPresets: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/actions/platform/settings/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/components/i18n/server", () => ({
  getTranslate: async () => ({ t: createTranslate("en", messages.en) }),
}));

import SettingsPage from "./page";

const stored = {
  signupEnabled: true,
  maintenanceBanner: { enabled: false, level: "info", message: { en: "", id: "" } },
  defaultCurrencies: ["IDR"],
  taxPresets: [{ name: "PB1", rateBps: 1000, inclusive: false }],
};

/** What the server renders for these settings: the page's async part, run by hand. */
async function server(data: typeof stored) {
  actions.getPlatformSettings.mockResolvedValue({ ok: true, data });
  const part = (SettingsPage().props as { children: ReactElement }).children;
  return (await (part.type as (p: object) => Promise<ReactNode>)(
    part.props as object,
  )) as ReactNode;
}
const wrap = (node: ReactNode) => (
  <I18nProvider locale="en" messages={messages.en}>
    {node}
  </I18nProvider>
);
const card = (name: string) => within(screen.getByRole("region", { name }));
const ok = { ok: true, data: undefined };

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("platform settings after a save that changes a value (BUG-024)", () => {
  it("keeps Saved. in the live region, and shows what was stored", async () => {
    actions.setSignupEnabled.mockResolvedValue(ok);
    const { rerender } = render(wrap(await server(stored)));
    const signup = () => card(messages.en["platform.settings.signup.title"]);
    await userEvent.click(signup().getByRole("switch"));
    await userEvent.click(signup().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    const status = signup().getByRole("status");

    rerender(wrap(await server({ ...stored, signupEnabled: false })));
    expect(signup().getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Saved.");
    expect((signup().getByRole("switch") as HTMLInputElement).checked).toBe(false);
    expect(signup().getByText(messages.en["platform.settings.signup.result.closed"])).toBeTruthy();
  });

  it("shows the value as the server stored it, and keeps Saved.", async () => {
    actions.setTaxPresets.mockResolvedValue(ok);
    const { rerender } = render(wrap(await server(stored)));
    const tax = () => card(messages.en["platform.settings.tax.title"]);
    const name = () => tax().getByLabelText(messages.en["platform.settings.tax.name"]);
    await userEvent.clear(name());
    await userEvent.type(name(), "VAT ");
    await userEvent.click(tax().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());

    const after = { ...stored, taxPresets: [{ name: "VAT", rateBps: 1000, inclusive: false }] };
    rerender(wrap(await server(after)));
    expect((name() as HTMLInputElement).value).toBe("VAT");
    expect(tax().getByRole("status").textContent).toBe("Saved.");
  });
});
