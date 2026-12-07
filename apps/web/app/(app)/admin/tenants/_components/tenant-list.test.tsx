// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createTranslate } from "@/components/i18n/translate";
import type { TenantListItem } from "@/lib/actions/platform/tenants/schemas";
import { messages } from "@/messages";
import { TenantFilters } from "./tenant-filters";
import { TenantPagination } from "./tenant-pagination";
import { TenantTable } from "./tenant-table";

afterEach(cleanup);
const t = createTranslate("en", messages.en);
const q = { search: "", packageKey: "", status: "", page: "" };

const row = (over: Partial<TenantListItem> = {}): TenantListItem => ({
  orgId: "11111111-1111-4111-8111-111111111111",
  name: "Warung Pusat",
  slug: "warung",
  status: "active",
  plan: { key: "pro", name: "Pro", subscriptionStatus: "trialing" },
  locationCount: 2,
  signedUpAt: "2026-12-01T03:00:00Z",
  lastActivityAt: null,
  ...over,
});

describe("TenantTable", () => {
  it("links to the detail and shows plan, status and no activity", () => {
    render(<TenantTable tenants={[row()]} locale="en" t={t} />);
    expect(screen.getByRole("link", { name: "Warung Pusat" }).getAttribute("href")).toBe(
      "/admin/tenants/11111111-1111-4111-8111-111111111111",
    );
    expect(screen.getByText("Pro")).toBeTruthy();
    expect(screen.getByText("Trial")).toBeTruthy();
    expect(screen.getByText("No activity")).toBeTruthy();
  });

  it("shows a suspended restaurant without a plan", () => {
    render(<TenantTable tenants={[row({ status: "suspended", plan: null })]} locale="en" t={t} />);
    expect(screen.getByText("Suspended")).toBeTruthy();
    expect(screen.getByText("No plan")).toBeTruthy();
  });
});

describe("TenantFilters", () => {
  it("is a GET form that keeps the current search and offers a clear link", () => {
    render(
      <TenantFilters
        query={{ ...q, search: "war", status: "suspended" }}
        plans={[{ key: "pro", name: "Pro" }]}
        t={t}
      />,
    );
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("war");
    expect(screen.getByRole("search").getAttribute("method")).toBe("get");
    expect(screen.getByRole("link", { name: "Clear filters" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Pro" })).toBeTruthy();
  });

  it("has no clear link when nothing is filtered", () => {
    render(<TenantFilters query={q} plans={[]} t={t} />);
    expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
  });
});

describe("TenantPagination", () => {
  it("renders nothing for one page", () => {
    const { container } = render(
      <TenantPagination query={q} page={1} pageSize={20} total={20} t={t} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("links to the neighbours and keeps the filters in the address", () => {
    render(
      <TenantPagination
        query={{ ...q, search: "war", status: "active" }}
        page={2}
        pageSize={20}
        total={50}
        t={t}
      />,
    );
    expect(screen.getByRole("link", { name: "Previous" }).getAttribute("href")).toBe(
      "/admin/tenants?search=war&status=active",
    );
    expect(screen.getByRole("link", { name: "Next" }).getAttribute("href")).toBe(
      "/admin/tenants?search=war&status=active&page=3",
    );
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
  });
});
