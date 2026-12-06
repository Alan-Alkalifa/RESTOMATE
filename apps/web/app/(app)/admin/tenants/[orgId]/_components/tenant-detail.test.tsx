// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { messages } from "@/messages";

const status = vi.hoisted(() => ({ setTenantStatus: vi.fn() }));
const actions = vi.hoisted(() => ({ sendOwnerPasswordReset: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/platform/tenants/status", () => status);
vi.mock("@/lib/actions/platform/tenants/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

import { OwnerReset } from "./owner-reset";
import { StatusAction } from "./status-action";
import { UsageMeter } from "./usage-meter";
import { createTranslate } from "@/components/i18n/translate";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";

const wrap = (node: React.ReactNode) =>
  render(
    <I18nProvider locale="en" messages={messages.en}>
      {node}
    </I18nProvider>,
  );

beforeAll(() => {
  // jsdom has no native dialog behaviour or matchMedia.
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

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("StatusAction", () => {
  it("asks for a typed reason before it suspends, and does not send an empty one", async () => {
    wrap(<StatusAction orgId={ORG} name="Warung" status="active" />);
    await userEvent.click(screen.getByRole("button", { name: "Suspend" }));
    await userEvent.click(screen.getByRole("button", { name: "Suspend restaurant" }));
    expect(status.setTenantStatus).not.toHaveBeenCalled();
    expect(await screen.findByText(messages.en["platform.reason.invalid"])).toBeTruthy();
  });

  it("sends the reason once and reads the page again", async () => {
    let resolve!: (v: unknown) => void;
    status.setTenantStatus.mockReturnValue(new Promise((r) => (resolve = r)));
    wrap(<StatusAction orgId={ORG} name="Warung" status="active" />);
    await userEvent.click(screen.getByRole("button", { name: "Suspend" }));
    await userEvent.type(screen.getByLabelText(/Reason/), "Chargeback dispute");
    const confirm = screen.getByRole("button", { name: "Suspend restaurant" });
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    expect(status.setTenantStatus).toHaveBeenCalledTimes(1);
    expect(status.setTenantStatus).toHaveBeenCalledWith({
      orgId: ORG,
      status: "suspended",
      reason: "Chargeback dispute",
    });
    resolve({ ok: true, data: undefined });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("offers reactivate for a suspended restaurant", async () => {
    status.setTenantStatus.mockResolvedValue({ ok: true, data: undefined });
    wrap(<StatusAction orgId={ORG} name="Warung" status="suspended" />);
    await userEvent.click(screen.getByRole("button", { name: "Reactivate" }));
    await userEvent.type(screen.getByLabelText(/Reason/), "Paid");
    await userEvent.click(screen.getByRole("button", { name: "Reactivate restaurant" }));
    await waitFor(() =>
      expect(status.setTenantStatus).toHaveBeenCalledWith({
        orgId: ORG,
        status: "active",
        reason: "Paid",
      }),
    );
  });

  it("shows a server failure and keeps the dialog open", async () => {
    status.setTenantStatus.mockResolvedValue({ ok: false, error: { code: "conflict" } });
    wrap(<StatusAction orgId={ORG} name="Warung" status="active" />);
    await userEvent.click(screen.getByRole("button", { name: "Suspend" }));
    await userEvent.type(screen.getByLabelText(/Reason/), "Abuse report");
    await userEvent.click(screen.getByRole("button", { name: "Suspend restaurant" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("OwnerReset", () => {
  it("confirms, sends once and says it was requested", async () => {
    actions.sendOwnerPasswordReset.mockResolvedValue({ ok: true, data: undefined });
    wrap(<OwnerReset orgId={ORG} userId={USER} />);
    await userEvent.click(screen.getByRole("button", { name: "Send password reset" }));
    await userEvent.click(screen.getByRole("button", { name: "Send email" }));
    await waitFor(() =>
      expect(actions.sendOwnerPasswordReset).toHaveBeenCalledWith({ orgId: ORG, userId: USER }),
    );
    expect(await screen.findByText("Password reset requested.")).toBeTruthy();
  });

  it("shows the failure in the dialog", async () => {
    actions.sendOwnerPasswordReset.mockResolvedValue({
      ok: false,
      error: { code: "rate_limited" },
    });
    wrap(<OwnerReset orgId={ORG} userId={USER} />);
    await userEvent.click(screen.getByRole("button", { name: "Send password reset" }));
    await userEvent.click(screen.getByRole("button", { name: "Send email" }));
    expect(await screen.findByText(messages.en["error.rate_limited"])).toBeTruthy();
  });
});

describe("UsageMeter", () => {
  const t = createTranslate("en", messages.en);
  const view = (usage: { used: number; limit: number | null }) =>
    render(<UsageMeter label="Tables" usage={usage} t={t} />);

  it("shows used of limit with a meter", () => {
    view({ used: 3, limit: 10 });
    expect(screen.getByText("3 of 10")).toBeTruthy();
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("3");
  });

  it("has no bar when there is no limit", () => {
    view({ used: 7, limit: null });
    expect(screen.getByText("7 (no limit)")).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("says so, in words, when use is above the limit", () => {
    view({ used: 12, limit: 10 });
    expect(screen.getByText("Over the limit")).toBeTruthy();
  });

  it("copes with a limit of zero", () => {
    view({ used: 0, limit: 0 });
    expect(screen.getByText("0 of 0")).toBeTruthy();
  });
});
