// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMenuLive } from "./use-menu-live";

const log = vi.hoisted(() => [] as string[]);
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabase/browser", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/menu-realtime", () => ({
  subscribeToMenu: async () => {
    log.push("join");
    return {
      unsubscribe: async () => {
        // Leaving takes a round trip to the server.
        await new Promise((resolve) => setTimeout(resolve, 20));
        log.push("left");
      },
    };
  },
}));
const router = { refresh: vi.fn() };

afterEach(async () => {
  cleanup();
  // The queue is one per page: let the last leave finish before the next test.
  await new Promise((resolve) => setTimeout(resolve, 60));
  log.length = 0;
});

describe("useMenuLive", () => {
  it("lets one screen leave the channel before the next one joins it", async () => {
    const first = renderHook(() => useMenuLive("loc"));
    await waitFor(() => expect(log).toEqual(["join"]));
    first.unmount();
    renderHook(() => useMenuLive("loc"));
    await waitFor(() => expect(log).toEqual(["join", "left", "join"]));
  });

  it("never joins for a screen that was left at once", async () => {
    renderHook(() => useMenuLive("loc")).unmount();
    renderHook(() => useMenuLive("loc"));
    await waitFor(() => expect(log).toEqual(["join"]));
  });
});
