// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import type { OnboardingState } from "@/lib/actions/onboarding/actions";
import type { PublicPackage } from "@/lib/actions/public/types";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  saveOnboardingLocation: vi.fn(),
  saveOnboardingBranding: vi.fn(),
  completeOnboarding: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/onboarding/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

import { Wizard } from "./wizard";

const state = (over: Partial<OnboardingState> = {}): OnboardingState => ({
  orgId: "11111111-1111-4111-8111-111111111111",
  slug: "warung",
  name: "Warung",
  step: "location",
  completedAt: null,
  location: {
    name: "Warung Pusat",
    address: "Jl. Merdeka 1",
    timezone: "Asia/Jakarta",
    currency: "IDR",
    taxBps: 1100,
    serviceChargeBps: 550,
    taxOnService: false,
    taxInclusive: false,
  },
  branding: { brandPrimary: null, brandAccent: null, logoUrl: null },
  plan: { packageKey: "trial", status: "trialing", trialEndsAt: "2026-12-20T00:00:00Z" },
  ...over,
});

const plan = (key: string, name: string, trialDays: number): PublicPackage => ({
  key,
  name,
  description: null,
  currency: "IDR",
  priceMonthly: 0,
  priceYearly: 0,
  trialDays,
  limits: { locations: null, staff: null, tables: null },
  features: {
    onlinePayments: false,
    reservations: false,
    customers: false,
    customRoles: false,
    staffSchedules: false,
    advancedReports: false,
    csvExport: false,
    themeCustomization: false,
    customDomain: false,
    loyalty: false,
  },
});

const show = (s: OnboardingState, plans: PublicPackage[] | null = []) =>
  render(
    <I18nProvider locale="en" messages={messages.en}>
      <Wizard state={s} plans={plans} />
    </I18nProvider>,
  );

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("onboarding wizard", () => {
  it("opens on the step still to do, prefilled from what was saved", () => {
    show(state({ step: "branding" }));
    expect(
      screen.getByRole("heading", { name: messages.en["onboarding.branding.title"] }),
    ).toBeTruthy();
    expect(screen.getByRole("listitem", { current: "step" }).textContent).toContain("Branding");
  });

  it("prefills the location form with percentages, and sends basis points", async () => {
    actions.saveOnboardingLocation.mockResolvedValue({
      ok: true,
      data: { locationId: "l", step: "branding" },
    });
    show(state());
    expect((screen.getByLabelText(/^tax/i) as HTMLInputElement).value).toBe("11");
    expect((screen.getByLabelText(/^service charge/i) as HTMLInputElement).value).toBe("5.5");
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.continue"] }));
    await waitFor(() =>
      expect(actions.saveOnboardingLocation).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Warung Pusat", taxBps: "1100", serviceChargeBps: "550" }),
      ),
    );
    expect(
      await screen.findByRole("heading", { name: messages.en["onboarding.branding.title"] }),
    ).toBeTruthy();
  });

  it("keeps the answers when going back", async () => {
    show(state({ step: "branding" }));
    await userEvent.type(
      screen.getByLabelText(messages.en["onboarding.branding.primary"]),
      "#1A7F5A",
    );
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.back"] }));
    const name = screen.getByLabelText(/location name/i) as HTMLInputElement;
    expect(name.value).toBe("Warung Pusat");
    await userEvent.clear(name);
    await userEvent.type(name, "Warung Dua");
    actions.saveOnboardingLocation.mockResolvedValue({
      ok: true,
      data: { locationId: "l", step: "branding" },
    });
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.continue"] }));
    const primary = (await screen.findByLabelText(
      messages.en["onboarding.branding.primary"],
    )) as HTMLInputElement;
    expect(primary.value).toBe("#1A7F5A");
  });

  it("refuses a bad colour on the client and keeps the form", async () => {
    show(state({ step: "branding" }));
    await userEvent.type(
      screen.getByLabelText(messages.en["onboarding.branding.primary"]),
      "green",
    );
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.continue"] }));
    expect(await screen.findByText(messages.en["onboarding.color.invalid"])).toBeTruthy();
    expect(actions.saveOnboardingBranding).not.toHaveBeenCalled();
  });

  it("skips branding without sending colours", async () => {
    actions.saveOnboardingBranding.mockResolvedValue({ ok: true, data: { step: "plan" } });
    show(state({ step: "branding" }));
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.skip"] }));
    await waitFor(() => expect(actions.saveOnboardingBranding).toHaveBeenCalled());
    const sent = actions.saveOnboardingBranding.mock.calls[0]![0] as FormData;
    expect(sent.get("skip")).toBe("true");
    expect(sent.get("brandPrimary")).toBeNull();
    expect(
      await screen.findByRole("heading", { name: messages.en["onboarding.plan.title"] }),
    ).toBeTruthy();
  });

  it("offers only plans with a trial, and finishes on the restaurant", async () => {
    actions.completeOnboarding.mockResolvedValue({
      ok: true,
      data: { packageKey: "pro", trialEndsAt: null, completedAt: "2026-12-07T00:00:00Z" },
    });
    show(state({ step: "plan" }), [plan("pro", "Pro", 14), plan("paid", "Paid only", 0)]);
    expect(screen.getByLabelText("Pro")).toBeTruthy();
    expect(screen.queryByLabelText("Paid only")).toBeNull();
    await userEvent.click(screen.getByLabelText("Pro"));
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.finish"] }));
    await waitFor(() =>
      expect(actions.completeOnboarding).toHaveBeenCalledWith({
        orgId: "11111111-1111-4111-8111-111111111111",
        packageKey: "pro",
      }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/warung"));
  });

  it("keeps the free trial by default, and still works when the plans did not load", async () => {
    actions.completeOnboarding.mockResolvedValue({
      ok: true,
      data: { packageKey: "trial", trialEndsAt: null, completedAt: "x" },
    });
    show(state({ step: "plan" }), null);
    expect(screen.getByText(messages.en["onboarding.plan.none"])).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.finish"] }));
    await waitFor(() =>
      expect(actions.completeOnboarding).toHaveBeenCalledWith({
        orgId: "11111111-1111-4111-8111-111111111111",
      }),
    );
  });

  it("shows the server's refusal and keeps the answers", async () => {
    actions.completeOnboarding.mockResolvedValue({
      ok: false,
      error: { code: "feature_unavailable", fieldErrors: { form: ["org.plan_limit.staff"] } },
    });
    show(state({ step: "plan" }));
    await userEvent.click(screen.getByRole("button", { name: messages.en["onboarding.finish"] }));
    expect(await screen.findByText(messages.en["org.plan_limit.staff"])).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("a native submit never puts field values in the URL (B1-T17)", () => {
  it.each(["location", "branding", "plan"] as const)(
    "the %s step is method=post, has no action, and is handled by script once loaded",
    (step) => {
      const { container } = show(state({ step }), [plan("pro", "Pro", 14)]);
      const form = container.querySelector("form");
      expect(form?.getAttribute("method")?.toLowerCase()).toBe("post");
      expect(form?.hasAttribute("action")).toBe(false);
      expect(fireEvent.submit(form!)).toBe(false);
    },
  );
});

describe("values changed in another session during setup (BUG-023)", () => {
  const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
  const tax = () => field(/^tax \(|^tax$/i);
  const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
  const next = () => click(messages.en["onboarding.continue"]);
  const back = () => click(messages.en["onboarding.back"]);
  const wrap = (s: OnboardingState) => (
    <I18nProvider locale="en" messages={messages.en}>
      <Wizard state={s} plans={[]} />
    </I18nProvider>
  );
  const at = (taxBps: number, over: Partial<NonNullable<OnboardingState["location"]>> = {}) =>
    state({ step: "branding", location: { ...state().location!, taxBps, ...over } });
  const saved = { ok: true, data: { locationId: "l", step: "branding" } };

  beforeEach(() => actions.saveOnboardingLocation.mockResolvedValue(saved));

  it("reads again when a step is shown again, and saves the newer rates", async () => {
    const { rerender } = render(wrap(at(1000)));
    await back();
    expect(refresh).toHaveBeenCalled();
    rerender(wrap(at(2500, { serviceChargeBps: 700 })));
    expect(tax().value).toBe("25");
    expect(field(/^service charge/i).value).toBe("7");
    await next();
    await waitFor(() =>
      expect(actions.saveOnboardingLocation).toHaveBeenCalledWith(
        expect.objectContaining({ taxBps: "2500", serviceChargeBps: "700" }),
      ),
    );
  });

  it("takes a later change even when it puts back the value the wizard first read", async () => {
    const { rerender } = render(wrap(state()));
    await userEvent.clear(tax());
    await userEvent.type(tax(), "10");
    await next();
    await screen.findByRole("heading", { name: messages.en["onboarding.branding.title"] });
    rerender(wrap(at(1000))); // the re-read after our own save
    rerender(wrap(at(1100))); // another session sets 11 again
    await back();
    expect(tax().value).toBe("11");
  });

  it("keeps what was typed and not yet saved", async () => {
    const { rerender } = render(wrap(at(1100)));
    const primary = () => field(new RegExp(messages.en["onboarding.branding.primary"], "i"));
    await userEvent.type(primary(), "#1A7F5A");
    await back();
    await userEvent.clear(field(/location name/i));
    await userEvent.type(field(/location name/i), "Warung Dua");
    rerender(wrap(at(2500))); // only the tax changed elsewhere
    expect(field(/location name/i).value).toBe("Warung Dua");
    expect(tax().value).toBe("25");
    await next();
    await screen.findByRole("heading", { name: messages.en["onboarding.branding.title"] });
    expect(primary().value).toBe("#1A7F5A");
  });
});
