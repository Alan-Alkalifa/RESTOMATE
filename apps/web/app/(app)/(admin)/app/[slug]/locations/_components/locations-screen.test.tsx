// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { MotionProvider } from "@/components/motion/provider";
import type { ManagedLocation } from "@/lib/actions/locations/actions";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  createLocation: vi.fn(),
  updateLocation: vi.fn(),
  setLocationActive: vi.fn(),
}));
const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/actions/locations/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { LocationsScreen } from "./locations-screen";

const loc = (over: Partial<ManagedLocation> = {}): ManagedLocation => ({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Pusat",
  address: "Jl. Merdeka 1",
  timezone: "Asia/Jakarta",
  currency: "IDR",
  taxBps: 1100,
  serviceChargeBps: 500,
  taxOnService: true,
  taxInclusive: false,
  isActive: true,
  ...over,
});
const ORG = "99999999-9999-4999-8999-999999999999";
const second = loc({ id: "22222222-2222-4222-8222-222222222222", name: "Cabang", address: null });

const show = (locations: ManagedLocation[], max: number | null = 5) =>
  render(
    <MotionProvider>
      <I18nProvider locale="en" messages={messages.en}>
        <LocationsScreen orgId={ORG} locations={locations} maxLocations={max} />
      </I18nProvider>
    </MotionProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

describe("locations screen", () => {
  it("lists locations with their rates, and how many of the plan are used", () => {
    show([loc(), second], 3);
    expect(screen.getByRole("heading", { name: "Locations", level: 1 })).toBeTruthy();
    expect(screen.getByText("2 of 3 locations in use")).toBeTruthy();
    expect(screen.getAllByText("Tax 11% · Service 5%")).toHaveLength(2);
    expect(screen.getByText("No address")).toBeTruthy();
  });

  it("shows an empty state with a way to add", () => {
    show([]);
    expect(screen.getByText(messages.en["locations.screen.empty.title"])).toBeTruthy();
  });

  it("disables adding at the plan limit and says so; deactivated ones don't count", () => {
    show(
      [loc(), loc({ id: "33333333-3333-4333-8333-333333333333", name: "Old", isActive: false })],
      1,
    );
    expect(screen.getByRole("status").textContent).toContain("1 locations");
    expect(
      (screen.getByRole("button", { name: "Add location" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // Reactivating needs a free slot too.
    expect((screen.getByRole("button", { name: "Reactivate" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("won't deactivate the only active location, and says why", () => {
    show([loc()]);
    expect(screen.getByText(messages.en["locations.screen.last_active_note"])).toBeTruthy();
    expect((screen.getByRole("button", { name: "Deactivate" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("adds a location with rates in basis points, then refreshes the shell", async () => {
    actions.createLocation.mockResolvedValue({ ok: true, data: { locationId: "x" } });
    show([loc()]);
    await userEvent.click(screen.getByRole("button", { name: "Add location" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Location name/), "Kemang");
    await userEvent.clear(within(dialog).getByLabelText(/^Tax/));
    await userEvent.type(within(dialog).getByLabelText(/^Tax/), "11,5");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add location" }));
    await waitFor(() => expect(actions.createLocation).toHaveBeenCalled());
    expect(actions.createLocation.mock.calls[0]![0]).toMatchObject({
      orgId: ORG,
      name: "Kemang",
      taxBps: "1150",
      taxInclusive: false,
    });
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("starts a new location with tax on the service charge checked (SMS-T38)", async () => {
    actions.createLocation.mockResolvedValue({ ok: true, data: { locationId: "x" } });
    show([loc({ taxOnService: false })]);
    await userEvent.click(screen.getByRole("button", { name: "Add location" }));
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByLabelText(messages.en["onboarding.field.tax_on_service"]);
    expect((box as HTMLInputElement).checked).toBe(true);
    await userEvent.type(within(dialog).getByLabelText(/^Location name/), "Kemang");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add location" }));
    await waitFor(() => expect(actions.createLocation).toHaveBeenCalled());
    expect(actions.createLocation.mock.calls[0]![0]).toMatchObject({ taxOnService: true });
  });

  it("shows the stored choice when editing (SMS-T38)", async () => {
    show([loc({ taxOnService: false }), second]);
    await userEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!);
    const box = within(screen.getByRole("dialog")).getByLabelText(
      messages.en["onboarding.field.tax_on_service"],
    );
    expect((box as HTMLInputElement).checked).toBe(false);
  });

  it("edits with the whole form, keeping currency and the stored tax-inclusive flag", async () => {
    actions.updateLocation.mockResolvedValue({ ok: true, data: { locationId: "x" } });
    show([loc({ taxInclusive: true }), second]);
    await userEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!);
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByLabelText(/^Location name/) as HTMLInputElement).value).toBe(
      "Pusat",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actions.updateLocation).toHaveBeenCalled());
    expect(actions.updateLocation.mock.calls[0]![0]).toMatchObject({
      locationId: "11111111-1111-4111-8111-111111111111",
      currency: "IDR",
      taxBps: "1100",
      serviceChargeBps: "500",
      taxOnService: true,
      taxInclusive: true,
    });
  });

  it("keeps everything typed and shows the server's message when a save is refused", async () => {
    actions.createLocation.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { name: ["location.name.taken"] } },
    });
    show([loc()]);
    await userEvent.click(screen.getByRole("button", { name: "Add location" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Location name/), "Pusat");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add location" }));
    expect(await screen.findByText(messages.en["location.name.taken"])).toBeTruthy();
    expect((within(dialog).getByLabelText(/^Location name/) as HTMLInputElement).value).toBe(
      "Pusat",
    );
  });

  it("shows the plan-limit refusal as a form message", async () => {
    actions.createLocation.mockResolvedValue({
      ok: false,
      error: { code: "feature_unavailable", fieldErrors: { form: ["org.plan_limit.locations"] } },
    });
    show([loc()]);
    await userEvent.click(screen.getByRole("button", { name: "Add location" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Location name/), "Kemang");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add location" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      messages.en["org.plan_limit.locations"],
    );
  });

  it("asks for a reason before deactivating, and sends it", async () => {
    actions.setLocationActive.mockResolvedValue({
      ok: true,
      data: { locationId: "x", active: false },
    });
    show([loc(), second]);
    await userEvent.click(screen.getAllByRole("button", { name: "Deactivate" })[1]!);
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Deactivate location" }));
    expect(actions.setLocationActive).not.toHaveBeenCalled();
    expect(within(dialog).getByText(messages.en["location.reason.required"])).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText(/^Why are you/), "Closed for renovation");
    await userEvent.click(within(dialog).getByRole("button", { name: "Deactivate location" }));
    await waitFor(() =>
      expect(actions.setLocationActive).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: "22222222-2222-4222-8222-222222222222",
        active: false,
        reason: "Closed for renovation",
      }),
    );
  });

  it("reactivates a deactivated location", async () => {
    actions.setLocationActive.mockResolvedValue({
      ok: true,
      data: { locationId: "x", active: true },
    });
    show(
      [loc(), loc({ id: "33333333-3333-4333-8333-333333333333", name: "Old", isActive: false })],
      5,
    );
    await userEvent.click(screen.getByRole("button", { name: "Reactivate" }));
    await waitFor(() =>
      expect(actions.setLocationActive).toHaveBeenCalledWith({
        orgId: ORG,
        locationId: "33333333-3333-4333-8333-333333333333",
        active: true,
      }),
    );
  });
});
