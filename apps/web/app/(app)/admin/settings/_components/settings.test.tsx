// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { createTranslate } from "@/components/i18n/translate";
import { BannerView } from "@/components/shell/banner-view";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  setSignupEnabled: vi.fn(),
  setMaintenanceBanner: vi.fn(),
  setDefaultCurrencies: vi.fn(),
  setTaxPresets: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/actions/platform/settings/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

import { BannerSetting } from "./banner-setting";
import { CurrenciesSetting } from "./currencies-setting";
import { SignupSetting } from "./signup-setting";
import { TaxSetting, bpsToPercent, percentToBps } from "./tax-setting";

const wrap = (node: React.ReactNode) =>
  render(
    <I18nProvider locale="en" messages={messages.en}>
      {node}
    </I18nProvider>,
  );
const ok = { ok: true, data: undefined };

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("percent and basis points", () => {
  it("round-trips the rates an admin types", () => {
    expect(bpsToPercent(1100)).toBe("11");
    expect(bpsToPercent(550)).toBe("5.5");
    expect(percentToBps("11")).toBe(1100);
    expect(percentToBps("5,5")).toBe(550);
    expect(percentToBps("0.07")).toBe(7);
  });
  it("refuses what it can't read, instead of rounding", () => {
    expect(percentToBps("")).toBeNaN();
    expect(percentToBps("abc")).toBeNaN();
    expect(percentToBps("1.005")).toBeNaN();
    expect(percentToBps("-1")).toBeNaN();
  });
});

describe("SignupSetting", () => {
  it("saves the switch as a real boolean and says what visitors get", async () => {
    actions.setSignupEnabled.mockResolvedValue(ok);
    wrap(<SignupSetting enabled />);
    expect(screen.getByText("Signups are open.")).toBeTruthy();
    await userEvent.click(screen.getByRole("switch", { name: "Allow new signups" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.setSignupEnabled).toHaveBeenCalledWith({ enabled: false }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("describes the stored value as closed", () => {
    wrap(<SignupSetting enabled={false} />);
    expect(screen.getByText(/Signups are closed\. Only invited staff/)).toBeTruthy();
  });
});

describe("BannerSetting", () => {
  const off = { enabled: false, level: "info" as const, message: { en: "", id: "" } };

  it("needs both languages while the banner is on, and sends nothing without them", async () => {
    wrap(<BannerSetting banner={off} />);
    await userEvent.click(screen.getByRole("switch", { name: "Show the banner" }));
    await userEvent.type(screen.getByLabelText("Message in English"), "Maintenance at 22:00");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(actions.setMaintenanceBanner).not.toHaveBeenCalled();
    expect(await screen.findByText(messages.en["platform.banner.message.required"])).toBeTruthy();
  });

  it("saves both messages and the level", async () => {
    actions.setMaintenanceBanner.mockResolvedValue(ok);
    wrap(<BannerSetting banner={off} />);
    await userEvent.click(screen.getByRole("switch", { name: "Show the banner" }));
    await userEvent.selectOptions(screen.getByLabelText("Level"), "critical");
    await userEvent.type(screen.getByLabelText("Message in English"), "Down at 22:00");
    await userEvent.type(screen.getByLabelText("Message in Bahasa Indonesia"), "Mati jam 22.00");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.setMaintenanceBanner).toHaveBeenCalledWith({
        enabled: true,
        level: "critical",
        message: { en: "Down at 22:00", id: "Mati jam 22.00" },
      }),
    );
  });

  it("previews each language with the real banner, as text", async () => {
    wrap(<BannerSetting banner={off} />);
    await userEvent.type(screen.getByLabelText("Message in English"), "<b>Hi</b>");
    // The preview is the real banner (role "status" for an info level); the text is not parsed.
    // The card's own (empty) "Saved." line is a status too.
    const preview = screen
      .getAllByRole("status")
      .find((el) => el.textContent?.includes("<b>Hi</b>"));
    expect(preview).toBeTruthy();
    expect(preview!.querySelector("b")).toBeNull();
    expect(screen.getByText(/The banner is off/)).toBeTruthy();
  });

  it("shows a server error on the message field", async () => {
    actions.setMaintenanceBanner.mockResolvedValue({
      ok: false,
      error: {
        code: "validation",
        fieldErrors: { "message.en": ["platform.banner.message.too_long"] },
      },
    });
    wrap(<BannerSetting banner={{ ...off, enabled: true, message: { en: "a", id: "b" } }} />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(messages.en["platform.banner.message.too_long"])).toBeTruthy();
  });
});

describe("BannerView", () => {
  const t = createTranslate("en", messages.en);
  it("says the level in words and announces a critical banner at once", () => {
    const { rerender } = render(<BannerView level="critical" message="Down" t={t} />);
    expect(screen.getByRole("alert").textContent).toContain("Important");
    rerender(<BannerView level="info" message="FYI" t={t} />);
    expect(screen.getByRole("status").textContent).toContain("Notice");
  });
});

describe("CurrenciesSetting", () => {
  it("adds, moves and removes, and saves the order", async () => {
    actions.setDefaultCurrencies.mockResolvedValue(ok);
    wrap(<CurrenciesSetting currencies={["IDR"]} />);
    await userEvent.type(screen.getByLabelText("Currency code"), "usd{Enter}");
    expect(actions.setDefaultCurrencies).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Move USD up" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.setDefaultCurrencies).toHaveBeenCalledWith({ currencies: ["USD", "IDR"] }),
    );
  });

  it("refuses an empty list and an unknown code before sending", async () => {
    wrap(<CurrenciesSetting currencies={["IDR"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove IDR" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(messages.en["platform.currencies.required"])).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Currency code"), "ZZZ");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(messages.en["platform.currencies.invalid"])).toBeTruthy();
    expect(actions.setDefaultCurrencies).not.toHaveBeenCalled();
  });

  it("says no visible effect today", () => {
    wrap(<CurrenciesSetting currencies={["IDR"]} />);
    expect(screen.getByText(/no screen uses this yet/)).toBeTruthy();
  });
});

describe("TaxSetting", () => {
  it("starts empty with a message", () => {
    wrap(<TaxSetting presets={[]} />);
    expect(screen.getByText("No tax presets yet.")).toBeTruthy();
  });

  it("saves rates as basis points", async () => {
    actions.setTaxPresets.mockResolvedValue(ok);
    wrap(<TaxSetting presets={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "Add tax preset" }));
    await userEvent.type(screen.getByLabelText("Name"), "PPN");
    await userEvent.type(screen.getByLabelText("Rate (%)"), "11");
    await userEvent.click(screen.getByLabelText("Price includes tax"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.setTaxPresets).toHaveBeenCalledWith({
        presets: [{ name: "PPN", rateBps: 1100, inclusive: true }],
      }),
    );
  });

  it("shows the rate error on its row and removes a row", async () => {
    wrap(<TaxSetting presets={[{ name: "PPN", rateBps: 1100, inclusive: false }]} />);
    const rate = screen.getByLabelText("Rate (%)");
    await userEvent.clear(rate);
    await userEvent.type(rate, "abc");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const row = screen.getByRole("list", { name: "Tax presets" });
    expect(await within(row).findByText(messages.en["platform.tax.rate.invalid"])).toBeTruthy();
    expect(actions.setTaxPresets).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove preset 1" }));
    expect(screen.getByText("No tax presets yet.")).toBeTruthy();
  });
});
