// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { messages } from "@/messages";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const actions = vi.hoisted(() => ({ createSampleData: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/actions/onboarding/actions", () => actions);

import { SampleData } from "./sample-data";

const ORG = "11111111-1111-4111-8111-111111111111";
const made = (more: object = {}) => ({
  ok: true,
  data: { alreadyDone: false, itemsCreated: 5, tablesRequested: 6, tablesCreated: 6, ...more },
});
const view = (offer: boolean, locale: "en" | "id" = "en") => (
  <I18nProvider locale={locale} messages={messages[locale]}>
    <SampleData orgId={ORG} offer={offer} />
  </I18nProvider>
);
const button = (key: keyof typeof messages.en) =>
  screen.getByRole("button", { name: messages.en[key] });

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  actions.createSampleData.mockResolvedValue(made());
});
afterEach(cleanup);

describe("SampleData", () => {
  it("adds the samples once, in the reader's language, and keeps saying so", async () => {
    const screenView = render(view(true, "id"));
    await userEvent.click(screen.getByRole("button", { name: messages.id["setup.sample.accept"] }));
    expect(actions.createSampleData).toHaveBeenCalledTimes(1);
    expect(actions.createSampleData).toHaveBeenCalledWith({ orgId: ORG, language: "id" });
    expect(router.refresh).toHaveBeenCalled();
    // The refresh finds a menu: the offer is gone, the result stays.
    screenView.rerender(view(false, "id"));
    expect(screen.getByRole("status").textContent).toContain("6");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says how many tables were made when the plan allows fewer", async () => {
    actions.createSampleData.mockResolvedValue(made({ tablesCreated: 3 }));
    render(view(true));
    await userEvent.click(button("setup.sample.accept"));
    expect(screen.getByRole("status").textContent).toBe(
      "Sample menu added. Your plan's table limit left room for 3 of 6 tables.",
    );
  });

  it("says nothing changed when it was done before", async () => {
    actions.createSampleData.mockResolvedValue(made({ alreadyDone: true, tablesCreated: 0 }));
    render(view(true));
    await userEvent.click(button("setup.sample.accept"));
    expect(screen.getByRole("status").textContent).toBe(messages.en["setup.sample.already"]);
  });

  it("can be skipped, stays skipped, and can be brought back", async () => {
    render(view(true));
    await userEvent.click(button("setup.sample.skip"));
    expect(actions.createSampleData).not.toHaveBeenCalled();
    cleanup();
    render(view(true));
    expect(screen.queryByRole("button", { name: messages.en["setup.sample.accept"] })).toBeNull();
    await userEvent.click(button("setup.sample.show"));
    expect(button("setup.sample.accept")).toBeTruthy();
  });

  it("shows why it failed and lets the owner try again", async () => {
    actions.createSampleData.mockResolvedValue({
      ok: false,
      error: { code: "not_found", fieldErrors: { form: ["onboarding.sample.location_not_found"] } },
    });
    render(view(true));
    await userEvent.click(button("setup.sample.accept"));
    expect(screen.getByRole("alert").textContent).toBe(
      messages.en["onboarding.sample.location_not_found"],
    );
    expect(button("setup.sample.accept")).toBeTruthy();
  });

  it("offers nothing once there is a menu", () => {
    const { container } = render(view(false));
    expect(container.textContent).toBe("");
  });
});
