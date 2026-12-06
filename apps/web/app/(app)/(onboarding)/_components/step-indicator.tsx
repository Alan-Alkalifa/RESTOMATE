"use client";

import { useI18n } from "@/components/i18n/provider";
import { cn } from "@/components/ui/cn";

export type WizardStep = "restaurant" | "location" | "branding" | "plan";
export const WIZARD_STEPS: readonly WizardStep[] = ["restaurant", "location", "branding", "plan"];

/**
 * The step indicator. The restaurant step is always done here (it is what created the restaurant).
 * Not colour alone: every step has a number or a tick, and a screen reader hears its state.
 */
export function StepIndicator({ current }: { current: WizardStep }) {
  const { t } = useI18n();
  const at = WIZARD_STEPS.indexOf(current);
  return (
    <nav aria-label={t("onboarding.steps.label")} className="flex flex-col gap-2">
      <p className="text-body-sm text-text-secondary">
        {t("onboarding.steps.count", { current: at + 1, total: WIZARD_STEPS.length })}
      </p>
      <ol className="flex items-center gap-2">
        {WIZARD_STEPS.map((step, index) => {
          const state = index < at ? "done" : index === at ? "current" : "todo";
          return (
            <li
              key={step}
              aria-current={state === "current" ? "step" : undefined}
              className="flex min-w-0 flex-1 flex-col gap-1"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-1 rounded-full",
                  state === "todo" ? "bg-dominant-200" : "bg-secondary-600",
                )}
              />
              <span
                className={cn(
                  "truncate text-body-sm",
                  state === "current" ? "font-semibold text-text" : "text-text-secondary",
                )}
              >
                <span aria-hidden="true">{state === "done" ? "✓ " : `${index + 1}. `}</span>
                {t(`onboarding.step.${step}`)}
                <span className="sr-only"> ({t(`onboarding.steps.${state}`)})</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
