"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { z } from "zod";
import { settingFieldErrors } from "@/lib/actions/platform/settings/schemas";

type Result = {
  ok: boolean;
  error?: { code: string; fieldErrors?: Record<string, string[]> };
};

/**
 * One setting's save, shared by the four forms. The schema runs in the browser first (the same one
 * the server uses); the action gets a plain object, as the contract requires. Field names are full
 * paths ("message.en", "presets.2.rateBps"). `form` is a message key for the whole form. While it
 * runs, `pending` is true and a second call is ignored. On success the page reads the server again.
 */
export function useSettingSave<S extends z.ZodType>(
  schema: S,
  action: (input: unknown) => Promise<Result>,
) {
  const router = useRouter();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [form, setForm] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  /** Call when the admin edits: the old "Saved." no longer describes the form. */
  const touched = () => setSaved(false);

  function save(input: unknown) {
    if (pending) return;
    setSaved(false);
    setForm(null);
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const [field, keys] of Object.entries(settingFieldErrors(parsed.error))) {
        if (keys[0]) out[field] = keys[0];
      }
      setFields(out);
      return;
    }
    setFields({});
    start(async () => {
      try {
        const result = await action(input);
        if (result.ok) {
          setSaved(true);
          router.refresh();
          return;
        }
        const out: Record<string, string> = {};
        for (const [field, keys] of Object.entries(result.error?.fieldErrors ?? {})) {
          if (keys[0]) out[field] = keys[0];
        }
        setFields(out);
        // No field to blame (the database refused it, or the server is down): a message for the form.
        if (Object.keys(out).length === 0) {
          setForm(
            result.error?.code === "validation"
              ? "platform.field.invalid"
              : `error.${result.error?.code ?? "unknown"}`,
          );
        } else if (out.form) setForm(out.form);
      } catch {
        setForm("error.unavailable");
      }
    });
  }

  return { fields, form, saved, pending, save, touched };
}
