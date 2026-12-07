// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { messages } from "@/messages";
import { SignupClosed } from "./signup-closed";

afterEach(cleanup);
const view = (next?: string) =>
  render(
    <I18nProvider locale="en" messages={messages.en}>
      <SignupClosed next={next} />
    </I18nProvider>,
  );

describe("SignupClosed", () => {
  it("says signups are closed, draws no form, and offers log in and home", () => {
    view();
    expect(screen.getByRole("heading", { name: "Signups are closed right now" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "Back to the home page" }).getAttribute("href")).toBe(
      "/",
    );
  });

  it("keeps `next` on the log-in link", () => {
    view("/app/warung");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe(
      "/login?next=%2Fapp%2Fwarung",
    );
  });
});
