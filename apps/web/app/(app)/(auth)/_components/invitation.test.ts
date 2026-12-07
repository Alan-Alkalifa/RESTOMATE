import { describe, expect, it } from "vitest";
import { isInvitationPath } from "./invitation";

describe("isInvitationPath", () => {
  it("accepts the invitation page, with or without a token", () => {
    expect(isInvitationPath("/invite/accept?token=abc")).toBe(true);
    expect(isInvitationPath("/invite/accept")).toBe(true);
  });
  it("refuses everything else, including look-alikes and unsafe paths", () => {
    expect(isInvitationPath(undefined)).toBe(false);
    expect(isInvitationPath("/app/warung")).toBe(false);
    expect(isInvitationPath("/invite/accepted")).toBe(false);
    expect(isInvitationPath("//evil.example/invite/accept")).toBe(false);
    expect(isInvitationPath("https://evil.example/invite/accept")).toBe(false);
  });
});
