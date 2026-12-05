// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({ checkSlug: vi.fn(), createOrganization: vi.fn() }));
vi.mock("@/lib/actions/organization/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CreateRestaurantForm } from "./create-restaurant-form";

const tree = (
  <I18nProvider locale="en" messages={messages.en}>
    <CreateRestaurantForm />
  </I18nProvider>
);

/** The server's HTML in the page, what the user typed into it, and only then React. */
async function typeThenHydrate(typed: Record<string, string>, check: string[] = []) {
  actions.checkSlug.mockResolvedValue({ ok: true, data: { available: true, reason: null } });
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(tree);
  const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  for (const [name, value] of Object.entries(typed)) field(name).value = value;
  for (const name of check) field(name).checked = true;
  await act(async () => {
    hydrateRoot(container, tree);
  });
  return field;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("create restaurant, typed before hydration (BUG-005)", () => {
  it("keeps the name and suggests the address from it", async () => {
    const field = await typeThenHydrate({ name: "Warung Sari" });
    expect(field("name").value).toBe("Warung Sari");
    expect(field("slug").value).toBe("warung-sari");
    await vi.waitFor(() => expect(actions.checkSlug).toHaveBeenCalledWith("warung-sari"));
  });

  it("keeps every other field, and an address the user chose", async () => {
    const field = await typeThenHydrate(
      {
        name: "Warung Sari",
        slug: "my-own",
        locationName: "Pusat",
        address: "Jl. Merdeka 1",
        timezone: "Asia/Makassar",
        tax: "10",
        service: "",
      },
      ["taxOnService"],
    );
    expect(field("name").value).toBe("Warung Sari");
    expect(field("slug").value).toBe("my-own");
    expect(field("locationName").value).toBe("Pusat");
    expect(field("address").value).toBe("Jl. Merdeka 1");
    expect(field("timezone").value).toBe("Asia/Makassar");
    expect(field("tax").value).toBe("10");
    expect(field("service").value).toBe("");
    expect(field("taxOnService").checked).toBe(true);
  });

  it("leaves the defaults alone when nothing was typed", async () => {
    const field = await typeThenHydrate({});
    expect(field("name").value).toBe("");
    expect(field("slug").value).toBe("");
    expect(field("timezone").value).toBe("Asia/Jakarta");
    expect(field("tax").value).toBe("11");
    expect(field("service").value).toBe("0");
    expect(field("taxOnService").checked).toBe(false);
  });
});
