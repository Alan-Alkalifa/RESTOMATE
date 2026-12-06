// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { createTranslate } from "@/components/i18n/translate";
import type { AdminPackage } from "@/lib/actions/platform/packages/schemas";
import { FEATURE_KEYS } from "@/lib/auth/keys";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  createPackage: vi.fn(),
  updatePackage: vi.fn(),
  archivePackage: vi.fn(),
  setDefaultPackage: vi.fn(),
}));
const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/actions/platform/packages/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

import { ArchiveButton } from "./archive-dialog";
import { formatPrice } from "./format";
import { MakeDefaultButton } from "./make-default-button";
import { PackageForm } from "./package-form";
import { PackageTable } from "./package-table";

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

const wrap = (node: React.ReactNode) =>
  render(
    <I18nProvider locale="en" messages={messages.en}>
      {node}
    </I18nProvider>,
  );

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("formatPrice", () => {
  it("uses lib/money for rupiah and the code for another currency", () => {
    expect(formatPrice(150000, "IDR")).toBe("Rp 150.000");
    expect(formatPrice(20, "USD")).toBe("USD 20");
  });
});

describe("PackageForm: create", () => {
  it("shows field errors from the shared schema and sends nothing", async () => {
    wrap(<PackageForm affected={0} />);
    await userEvent.click(screen.getByRole("button", { name: "Create plan" }));
    expect(actions.createPackage).not.toHaveBeenCalled();
    expect(await screen.findByText(messages.en["platform.key.invalid"])).toBeTruthy();
    expect(screen.getByText(messages.en["platform.name.invalid"])).toBeTruthy();
  });

  it("creates with null for an unlimited limit, then returns to the list", async () => {
    actions.createPackage.mockResolvedValue({ ok: true, data: { packageId: ID } });
    wrap(<PackageForm affected={0} />);
    await userEvent.type(screen.getByLabelText(/^Key/), "growth");
    await userEvent.type(screen.getByLabelText(/^Name/), "Growth");
    // Locations, staff, tables: the second "No limit" is staff.
    await userEvent.click(screen.getAllByLabelText("No limit")[1]);
    await userEvent.click(screen.getByRole("button", { name: "Create plan" }));
    await waitFor(() => expect(actions.createPackage).toHaveBeenCalledTimes(1));
    const sent = actions.createPackage.mock.calls[0][0];
    expect(sent).toMatchObject({ key: "growth", name: "Growth", maxStaff: null, maxLocations: 1 });
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/admin/packages"));
  });

  it("shows a taken key on the key field", async () => {
    actions.createPackage.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { key: ["platform.key.taken"] } },
    });
    wrap(<PackageForm affected={0} />);
    await userEvent.type(screen.getByLabelText(/^Key/), "pro");
    await userEvent.type(screen.getByLabelText(/^Name/), "Pro");
    await userEvent.click(screen.getByRole("button", { name: "Create plan" }));
    expect(await screen.findByText(messages.en["platform.key.taken"])).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("PackageForm: edit", () => {
  it("locks the key and warns how many restaurants are affected", () => {
    wrap(<PackageForm pkg={pkg()} affected={7} />);
    expect((screen.getByLabelText(/^Key/) as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByRole("note").textContent).toContain("7 restaurants");
  });

  it("asks before saving when restaurants are on the plan", async () => {
    actions.updatePackage.mockResolvedValue({ ok: true, data: undefined });
    wrap(<PackageForm pkg={pkg()} affected={2} />);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(actions.updatePackage).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: "Save and apply" }));
    await waitFor(() => expect(actions.updatePackage).toHaveBeenCalledTimes(1));
    expect(actions.updatePackage.mock.calls[0][0]).toMatchObject({
      packageId: ID,
      maxStaff: null,
      priceMonthly: 150000,
    });
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(await screen.findByText("Plan saved.")).toBeTruthy();
  });

  it("saves without a prompt when nobody is on the plan", async () => {
    actions.updatePackage.mockResolvedValue({ ok: true, data: undefined });
    wrap(<PackageForm pkg={pkg()} affected={0} />);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actions.updatePackage).toHaveBeenCalledTimes(1));
  });

  it("asks when the count is unknown, never treats it as zero", async () => {
    wrap(<PackageForm pkg={pkg()} affected={null} />);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("button", { name: "Save and apply" })).toBeTruthy();
    expect(actions.updatePackage).not.toHaveBeenCalled();
  });

  it("shows a server failure on the form", async () => {
    actions.updatePackage.mockResolvedValue({ ok: false, error: { code: "not_found" } });
    wrap(<PackageForm pkg={pkg()} affected={0} />);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(messages.en["error.not_found"])).toBeTruthy();
  });
});

describe("ArchiveButton", () => {
  it("confirms, says restaurants keep the plan, then archives", async () => {
    actions.archivePackage.mockResolvedValue({ ok: true, data: undefined });
    wrap(<ArchiveButton packageId={ID} name="Pro" isDefault={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(screen.getByText(/Restaurants on it keep it/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Archive plan" }));
    await waitFor(() => expect(actions.archivePackage).toHaveBeenCalledWith({ packageId: ID }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });

  it("is disabled for the default plan", () => {
    wrap(<ArchiveButton packageId={ID} name="Pro" isDefault />);
    expect((screen.getByRole("button", { name: "Archive" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("shows the server's reason", async () => {
    actions.archivePackage.mockResolvedValue({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["platform.package.is_default"] } },
    });
    wrap(<ArchiveButton packageId={ID} name="Pro" isDefault={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Archive plan" }));
    expect(await screen.findByText(messages.en["platform.package.is_default"])).toBeTruthy();
  });
});

describe("MakeDefaultButton", () => {
  it("makes the plan the default and refreshes", async () => {
    actions.setDefaultPackage.mockResolvedValue({ ok: true, data: undefined });
    wrap(<MakeDefaultButton packageId={ID} />);
    await userEvent.click(screen.getByRole("button", { name: "Make default" }));
    await waitFor(() => expect(actions.setDefaultPackage).toHaveBeenCalledWith({ packageId: ID }));
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
  });
});

describe("PackageTable", () => {
  const t = createTranslate("en", messages.en);
  it("shows price, trial, limits with no limit, and badges", () => {
    wrap(<PackageTable packages={[pkg({ isDefault: true })]} t={t} />);
    expect(screen.getByText("Rp 150.000")).toBeTruthy();
    expect(screen.getByText("14 days")).toBeTruthy();
    expect(screen.getByText("Locations: 3, staff: no limit, tables: 40")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    // The default plan can't be archived.
    expect((screen.getByRole("button", { name: "Archive" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: "Make default" })).toBeNull();
  });

  it("offers no actions but Edit for an archived plan", () => {
    wrap(<PackageTable packages={[pkg({ isActive: false })]} t={t} />);
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });
});
