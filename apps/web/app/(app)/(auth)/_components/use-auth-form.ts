"use client";

import { useCallback, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import type { ZodType } from "zod";
import type { ActionErrorCode, ActionResult } from "@/lib/auth";
import { useI18n } from "@/components/i18n/provider";

/**
 * The state of one auth form. Values live in React state, not in the DOM, so a refused submit keeps
 * everything the user typed (React resets uncontrolled fields after a form action). The same Zod
 * schema the server uses runs first; then the Server Action runs, and its answer is shown by code and
 * field message keys: the server sends no text.
 */

export type FormError = { code: ActionErrorCode; fieldErrors?: Record<string, string[]> };

type Options<V extends Record<string, string>, D> = {
  initial: V;
  schema: ZodType;
  /** Fixed extras sent with the values (`next`, `locale`). Never shown. */
  extra?: Record<string, unknown>;
  /** Calls the Server Action. It resolves to nothing when the action redirects. */
  submit: (input: Record<string, unknown>) => Promise<ActionResult<D> | void>;
  onSuccess?: (data: D, values: V) => void;
};

const isRedirect = (thrown: unknown) =>
  String((thrown as { digest?: unknown } | null)?.digest ?? "").startsWith("NEXT_REDIRECT");

const subscribeNever = () => () => {};

/** False in the server's HTML and while React hydrates it, true from the first client render after. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}

export function useAuthForm<V extends Record<string, string>, D = void>({
  initial,
  schema,
  extra,
  submit,
  onSuccess,
}: Options<V, D>) {
  const { t } = useI18n();
  const [values, setValues] = useState<V>(initial);
  const [error, setError] = useState<FormError | null>(null);
  const [pending, startTransition] = useTransition();
  const [defaults] = useState(initial);
  // Until React has taken over, nothing handles a submit: the button stays disabled (which also stops
  // Enter from submitting natively) and the fields keep what the user types (B1-T12, BUG-005).
  const ready = useHydrated();

  // A callback ref runs when the form mounts, before any other render: take over what was typed into
  // the server's HTML.
  const captureTyped = useCallback(
    (form: HTMLFormElement | null) => {
      if (!form) return;
      const typed: Record<string, string> = {};
      for (const key of Object.keys(defaults)) {
        const control = form.elements.namedItem(key);
        if (control instanceof HTMLInputElement && control.value !== defaults[key]) {
          typed[key] = control.value;
        }
      }
      // A no-op when the state already holds them, so a ref that runs on every render settles.
      setValues((all) =>
        Object.entries(typed).every(([key, value]) => all[key] === value)
          ? all
          : { ...all, ...typed },
      );
    },
    [defaults],
  );

  function setValue<K extends keyof V>(name: K, value: V[K]) {
    setValues((all) => ({ ...all, [name]: value }));
    // Typing again clears that field's message, nothing else.
    setError((current) => {
      if (!current?.fieldErrors?.[name as string]) return current;
      const rest = { ...current.fieldErrors };
      delete rest[name as string];
      return { ...current, fieldErrors: rest };
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run();
  }

  /** A password is not kept once it has done its work (BUG-021). */
  function forgetPasswords() {
    setValues((all) => {
      const next = { ...all };
      for (const key of Object.keys(next)) {
        if (/password/i.test(key)) (next as Record<string, string>)[key] = "";
      }
      return next;
    });
  }

  /** Validates, then calls the action. Also used by the "Try again" button. */
  function run() {
    if (pending) return;
    const payload = { ...values, ...extra };
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const name = String(issue.path[0] ?? "form");
        (fieldErrors[name] ??= []).push(issue.message);
      }
      setError({ code: "validation", fieldErrors });
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await submit(payload);
        if (!result) return forgetPasswords(); // the action redirected
        if (result.ok) {
          forgetPasswords();
          onSuccess?.(result.data, values);
        } else setError(result.error);
      } catch (thrown) {
        // A redirecting action reaches the caller as a rejection: it worked, and the page is leaving.
        if (isRedirect(thrown)) forgetPasswords();
        else setError({ code: "unavailable" });
      }
    });
  }

  /** The first message of a field, translated, or undefined. */
  function fieldError(name: keyof V & string): string | undefined {
    const key = error?.fieldErrors?.[name]?.[0];
    return key ? t(key) : undefined;
  }

  return {
    values,
    setValue,
    error,
    setError,
    pending,
    ready,
    captureTyped,
    onSubmit,
    run,
    fieldError,
  };
}
