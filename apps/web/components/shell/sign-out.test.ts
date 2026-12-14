// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signOutAndReload } from "./sign-out";

const assign = vi.fn();
beforeEach(() => {
  assign.mockClear();
  vi.stubGlobal("location", { assign });
});

describe("sign out ends with a full page load (BUG-021)", () => {
  it("loads the login page after the action's redirect", async () => {
    const redirect = Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;/login" });
    await signOutAndReload(() => Promise.reject(redirect));
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("goes where it is told", async () => {
    await signOutAndReload(() => Promise.resolve(), "/login?next=%2Finvite");
    expect(assign).toHaveBeenCalledWith("/login?next=%2Finvite");
  });

  it("stays put when signing out failed", async () => {
    await expect(signOutAndReload(() => Promise.reject(new Error("offline")))).rejects.toThrow();
    expect(assign).not.toHaveBeenCalled();
  });
});
