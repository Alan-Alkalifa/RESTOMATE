// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const read = vi.hoisted(() => ({ getPublicSettings: vi.fn() }));
vi.mock("@/lib/actions/platform/settings/read", () => read);
vi.mock("@/components/i18n/server", () => ({ getLocale: vi.fn() }));

import { MaintenanceBanner } from "./maintenance-banner";

afterEach(cleanup);

const settings = (banner: unknown) => ({ signupEnabled: true, maintenanceBanner: banner });

describe("MaintenanceBanner", () => {
  it("shows the message in the page's language", async () => {
    read.getPublicSettings.mockResolvedValue(
      settings({ level: "warning", message: { en: "Down at 22:00", id: "Mati jam 22.00" } }),
    );
    render(await MaintenanceBanner({ locale: "id" }));
    expect(screen.getByText("Mati jam 22.00")).toBeTruthy();
    expect(screen.getByText("Peringatan")).toBeTruthy();
    expect(screen.queryByText("Down at 22:00")).toBeNull();
  });

  it("renders nothing while the banner is off", async () => {
    read.getPublicSettings.mockResolvedValue(settings(null));
    expect(await MaintenanceBanner({ locale: "en" })).toBeNull();
  });

  it("renders nothing for a language with no text, not an empty bar", async () => {
    read.getPublicSettings.mockResolvedValue(
      settings({ level: "info", message: { en: "Hello", id: "" } }),
    );
    expect(await MaintenanceBanner({ locale: "id" })).toBeNull();
  });

  it("shows markup as text", async () => {
    read.getPublicSettings.mockResolvedValue(
      settings({ level: "info", message: { en: "<script>x</script>", id: "x" } }),
    );
    const { container } = render(await MaintenanceBanner({ locale: "en" }));
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>x</script>")).toBeTruthy();
  });
});
