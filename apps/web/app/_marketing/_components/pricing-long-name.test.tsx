// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTranslate } from "@/components/i18n/translate";
import type { PublicPackage } from "@/lib/actions/public/types";
import { messages } from "@/messages";
import { Cards, Comparison } from "../_pages/pricing";

vi.mock("@/lib/actions/public/packages", () => ({ getPublicPackages: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const NAME = `QALimits${"x".repeat(60)}`;
const plan = {
  key: "long",
  name: NAME,
  description: null,
  currency: "IDR",
  priceMonthly: 0,
  priceYearly: 0,
  trialDays: 0,
  limits: { locations: 1, staff: 1, tables: 1 },
  features: {},
} as unknown as PublicPackage;
const t = createTranslate("en", messages.en);

afterEach(cleanup);

// jsdom has no layout, so this checks what lets the name break. The widths were measured in a browser.
describe("pricing with a long plan name (320 px reflow)", () => {
  it("lets the name break in the card, its button and the comparison table", () => {
    render(
      <>
        <Cards plans={[plan]} t={t} />
        <Comparison plans={[plan]} t={t} />
      </>,
    );
    const heading = screen.getByRole("heading", { name: NAME });
    expect(heading.parentElement!.className).toContain("wrap-anywhere");
    const button = screen.getByRole("link", { name: new RegExp(NAME) });
    expect(button.className).toContain("whitespace-normal!");
    expect(button.className).toContain("h-auto!");
    expect(screen.getByRole("columnheader", { name: NAME }).className).toContain("wrap-anywhere");
  });
});
