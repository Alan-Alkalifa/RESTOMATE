// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { FEATURE_KEYS } from "@/lib/auth/keys";
import { messages } from "@/messages";
import { NO_UPGRADE, UpgradeCard, UpgradeNotice } from "./upgrade";

afterEach(cleanup);
const wrap = (node: React.ReactNode, locale: "en" | "id" = "en") =>
  render(
    <I18nProvider locale={locale} messages={messages[locale]}>
      {node}
    </I18nProvider>,
  );
const owner = { canUpgrade: true, href: "https://restomate.test/pricing" };

describe("UpgradeCard", () => {
  it("names the feature, reassures, and links to the plans for someone who manages billing", () => {
    wrap(<UpgradeCard feature="custom_roles" access={owner} id="x" />);
    expect(screen.getByRole("status").getAttribute("id")).toBe("x");
    expect(
      screen.getByRole("heading", { name: "Your plan doesn't include custom roles" }),
    ).toBeTruthy();
    expect(screen.getByText(/Everything you already have stays/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See plans" }).getAttribute("href")).toBe(owner.href);
  });

  it("tells everyone else whom to ask, with no link", () => {
    wrap(<UpgradeCard feature="loyalty" access={NO_UPGRADE} />);
    expect(screen.getByText(/Ask the person who manages billing/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("has no link when no address is known, even for the owner", () => {
    wrap(<UpgradeCard feature="loyalty" access={{ canUpgrade: true, href: null }} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows extra text and works in Bahasa Indonesia", () => {
    wrap(
      <UpgradeCard feature="reservations" access={owner}>
        <p>Built-in roles still work.</p>
      </UpgradeCard>,
      "id",
    );
    expect(screen.getByText("Built-in roles still work.")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe("Paket Anda tidak mencakup reservasi");
    expect(screen.getByRole("link", { name: "Lihat paket" })).toBeTruthy();
  });

  it("has a name for every feature in both languages", () => {
    for (const locale of ["en", "id"] as const) {
      for (const key of FEATURE_KEYS) {
        expect(messages[locale][`upgrade.feature.${key}`]).toBeTruthy();
      }
    }
  });
});

describe("UpgradeNotice", () => {
  it("says the limit is used up and offers the plans", () => {
    wrap(<UpgradeNotice limit="staff" max={5} access={owner} />);
    expect(screen.getByRole("status").textContent).toContain("Your plan allows 5 staff");
    expect(screen.getByText(/Upgrade your plan to add more/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See plans" })).toBeTruthy();
  });

  it("covers locations and tables, and a member without billing gets no link", () => {
    wrap(<UpgradeNotice limit="locations" max={1} access={NO_UPGRADE} />);
    expect(screen.getByRole("status").textContent).toContain("1 locations");
    expect(screen.getByText(/Ask the person who manages billing/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    wrap(<UpgradeNotice limit="tables" max={10} access={NO_UPGRADE} />, "id");
    expect(screen.getByRole("status").textContent).toContain("10 meja");
  });
});
