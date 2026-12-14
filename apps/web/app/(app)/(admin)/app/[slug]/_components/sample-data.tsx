"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { createSampleData } from "@/lib/actions/onboarding/actions";

type Made = { alreadyDone: boolean; tablesRequested: number; tablesCreated: number };

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** "Not now" is remembered on this device only; the offer stays one press away. */
const skippedKey = (orgId: string) => `sample-offer-skipped:${orgId}`;
function readSkipped(orgId: string) {
  try {
    return window.localStorage.getItem(skippedKey(orgId)) === "1";
  } catch {
    return false; // storage blocked: just offer
  }
}
function writeSkipped(orgId: string, skipped: boolean) {
  try {
    if (skipped) window.localStorage.setItem(skippedKey(orgId), "1");
    else window.localStorage.removeItem(skippedKey(orgId));
  } catch {
    // Storage blocked: the choice can't be kept, which only means the offer shows again.
  }
  for (const listener of listeners) listener();
}

/**
 * The optional quick start (menu.md §9). Offered while the menu is empty; never forced. Keep it
 * mounted when `offer` turns false, so the result of an accept stays on screen after the refresh.
 */
export function SampleData({ orgId, offer }: { orgId: string; offer: boolean }) {
  const { t, locale, number } = useI18n();
  const router = useRouter();
  const skipped = useSyncExternalStore(
    subscribe,
    () => readSkipped(orgId),
    () => false,
  );
  // Set when "Not now" couldn't be stored.
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);

  function accept() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await createSampleData({ orgId, language: locale });
        if (!result.ok) {
          const key = fieldMessageKey(result.error, "form");
          return setError(t(key ?? errorMessageKey(result.error)));
        }
        setMade(result.data);
        router.refresh();
      } catch {
        setError(t("error.unavailable"));
      }
    });
  }

  if (made) {
    const short = made.tablesCreated < made.tablesRequested;
    return (
      <p role="status" className="rounded-md bg-success-50 p-4 text-body text-success-700">
        {made.alreadyDone
          ? t("setup.sample.already")
          : short
            ? t("setup.sample.added_fewer", {
                count: number(made.tablesCreated),
                requested: number(made.tablesRequested),
              })
            : t("setup.sample.added", { count: number(made.tablesCreated) })}
      </p>
    );
  }
  if (!offer) return null;

  if (skipped || hidden) {
    return (
      <Button
        variant="ghost"
        className="self-start"
        onClick={() => {
          setHidden(false);
          writeSkipped(orgId, false);
        }}
      >
        {t("setup.sample.show")}
      </Button>
    );
  }

  return (
    <section
      aria-labelledby="sample-title"
      className="flex flex-col gap-3 rounded-lg border border-border bg-dominant-50 p-4"
    >
      <div className="flex flex-col gap-1">
        <h3 id="sample-title" className="text-body-lg font-semibold text-text">
          {t("setup.sample.title")}
        </h3>
        <p className="text-body-sm text-text-secondary">{t("setup.sample.description")}</p>
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button loading={pending} onClick={accept}>
          {t("setup.sample.accept")}
        </Button>
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setHidden(true);
            writeSkipped(orgId, true);
          }}
        >
          {t("setup.sample.skip")}
        </Button>
      </div>
    </section>
  );
}
