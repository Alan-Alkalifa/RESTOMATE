// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n/provider";
import { messages } from "@/messages";

const actions = vi.hoisted(() => ({
  login: vi.fn(),
  signup: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendConfirmation: vi.fn(),
  resetPassword: vi.fn(),
}));
vi.mock("@/lib/actions/auth/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import { ForgotForm } from "./forgot-form";
import { LoginForm } from "./login-form";
import { ResetForm } from "./reset-form";
import { SignupForm } from "./signup-form";

const wrap = (ui: ReactNode) => (
  <I18nProvider locale="en" messages={messages.en}>
    {ui}
  </I18nProvider>
);

/** The server's HTML, what the user typed into it, and only then React. */
async function typeThenHydrate(ui: ReactNode, typed: Record<string, string>) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(wrap(ui));
  const submit = () => container.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const disabledBefore = submit().disabled;
  for (const [name, value] of Object.entries(typed)) field(name).value = value;
  await act(async () => {
    hydrateRoot(container, wrap(ui));
  });
  return { field, submit, disabledBefore };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("auth forms typed before hydration (B1-T12)", () => {
  it.each([
    ["login", <LoginForm key="l" />, { email: "sari@example.com", password: "secret-pass" }],
    [
      "signup",
      <SignupForm key="s" />,
      { fullName: "Sari", email: "sari@example.com", password: "secret-pass" },
    ],
    ["forgot", <ForgotForm key="f" />, { email: "sari@example.com" }],
    [
      "reset",
      <ResetForm key="r" />,
      { password: "secret-pass-1", confirmPassword: "secret-pass-1" },
    ],
  ] as const)(
    "%s: the submit button is off in the server HTML, then on; typed values stay",
    async (_name, ui, typed) => {
      const { field, submit, disabledBefore } = await typeThenHydrate(ui, typed);
      expect(disabledBefore).toBe(true);
      expect(submit().disabled).toBe(false);
      for (const [name, value] of Object.entries(typed)) expect(field(name).value).toBe(value);
    },
  );
});
