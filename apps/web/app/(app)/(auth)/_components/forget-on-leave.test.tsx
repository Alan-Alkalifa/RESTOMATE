// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity, StrictMode, useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

import { ForgetOnLeave } from "./forget-on-leave";
import { LoginForm } from "./login-form";
import { ResetForm } from "./reset-form";
import { SignupForm } from "./signup-form";

/** The page as Next keeps it: hidden while another route shows. */
function Page({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(true);
  return (
    <I18nProvider locale="en" messages={messages.en}>
      <button onClick={() => setShown((s) => !s)}>navigate</button>
      <Activity mode={shown ? "visible" : "hidden"}>
        <ForgetOnLeave>{children}</ForgetOnLeave>
      </Activity>
    </I18nProvider>
  );
}

const navigate = () => userEvent.click(screen.getByRole("button", { name: "navigate" }));
const inputs = () => [...document.querySelectorAll("input")];
const passwords = () => [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')];
async function fill() {
  for (const input of inputs()) {
    await userEvent.type(input, input.type === "email" ? "a@b.co" : "password123");
  }
}

beforeEach(() => vi.clearAllMocks());

describe.each([
  ["login", <LoginForm key="l" />],
  ["signup", <SignupForm key="s" />],
  ["reset password", <ResetForm key="r" />],
])("%s after leaving (BUG-021)", (_name, form) => {
  it("holds nothing that was typed, on screen or in the hidden page", async () => {
    render(<Page>{form}</Page>);
    await fill();
    const old = inputs();

    await navigate();
    // While another page shows, neither the old inputs nor the new ones hold anything.
    await waitFor(() => expect(old.map((i) => i.value)).toEqual(old.map(() => "")));
    expect(inputs().map((i) => i.value)).toEqual(inputs().map(() => ""));

    await navigate();
    expect(inputs().map((i) => i.value)).toEqual(inputs().map(() => ""));
  });
});

describe("after a successful submit (BUG-021)", () => {
  it.each([
    ["the action returns nothing", () => Promise.resolve(undefined)],
    [
      "the redirect arrives as a rejection",
      () => Promise.reject(Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;/app" })),
    ],
  ])("keeps no password when %s", async (_name, answer) => {
    actions.login.mockImplementation(answer);
    render(<Page>{<LoginForm />}</Page>);
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(passwords()[0]!.value).toBe(""));
    expect(screen.queryByText(messages.en["error.unavailable"])).toBeNull();
  });

  it("is not emptied just because React runs effects twice in development", async () => {
    render(
      <StrictMode>
        <Page>
          <LoginForm />
        </Page>
      </StrictMode>,
    );
    const email = screen.getByLabelText(/email/i);
    await Promise.resolve();
    expect(screen.getByLabelText(/email/i)).toBe(email);
  });
});
