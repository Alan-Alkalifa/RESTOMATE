"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Checkbox, Field, Input, Radio, Textarea } from "@/components/ui/field";
import {
  completeOnboarding,
  saveOnboardingBranding,
  saveOnboardingLocation,
  type OnboardingState,
} from "@/lib/actions/onboarding/actions";
import { LOGO_MAX_BYTES, LOGO_TYPES, type OnboardingStep } from "@/lib/actions/onboarding/schemas";
import { fieldErrorsOf, locationSchema } from "@/lib/actions/locations/schemas";
import type { PublicPackage } from "@/lib/actions/public/types";
import { DEFAULT_TIMEZONE } from "@/lib/actions/organization/schemas";
import { TimezoneSelect, bpsToPercent, percentToBps } from "./location-fields";
import { StepIndicator, type WizardStep } from "./step-indicator";

type View = "location" | "branding" | "plan";
const VIEWS: readonly View[] = ["location", "branding", "plan"];
const COLOR = /^#[0-9a-fA-F]{6}$/;

type FormError = { code: string; fieldErrors?: Record<string, string[]> };

type Answers = {
  location: {
    name: string;
    address: string;
    timezone: string;
    taxPercent: string;
    servicePercent: string;
    taxOnService: boolean;
  };
  branding: { primary: string; accent: string; logo: File | null };
  /** `""` keeps the trial the restaurant started with. */
  packageKey: string;
};

function initialAnswers(state: OnboardingState): Answers {
  const loc = state.location;
  return {
    location: {
      name: loc?.name ?? state.name,
      address: loc?.address ?? "",
      timezone: loc?.timezone ?? DEFAULT_TIMEZONE,
      taxPercent: bpsToPercent(loc?.taxBps ?? 1100),
      servicePercent: bpsToPercent(loc?.serviceChargeBps ?? 0),
      taxOnService: loc?.taxOnService ?? false,
    },
    branding: {
      primary: state.branding.brandPrimary ?? "",
      accent: state.branding.brandAccent ?? "",
      logo: null,
    },
    packageKey: "",
  };
}

/**
 * What was typed, brought up to date: a field takes the server's value only when that changed since
 * the wizard last knew it, so someone else's change is shown and unsaved typing is kept (BUG-023).
 */
function newer<T extends object>(typed: T, known: T, server: T): T {
  const out = { ...typed };
  for (const key of Object.keys(server) as (keyof T)[]) {
    if (server[key] !== known[key]) out[key] = server[key];
  }
  return out;
}

const indexOfStep = (step: OnboardingStep): number =>
  step === "done" ? VIEWS.length : VIEWS.indexOf(step);

/**
 * The setup wizard: location, branding (skippable) and plan. It opens on the step the server says is
 * still to do (`state.step`), prefilled from what was saved. Going back keeps every answer, because
 * the answers live here and not in a step. Each time a step is shown the saved values are read
 * again, and Continue waits for them. Saving an earlier step again changes its data and leaves the
 * step the server holds where it is.
 */
export function Wizard({
  state,
  plans,
}: {
  state: OnboardingState;
  plans: PublicPackage[] | null;
}) {
  const { t, date } = useI18n();
  const router = useRouter();
  const [view, setView] = useState<View>(() => VIEWS[Math.min(indexOfStep(state.step), 2)]!);
  const [answers, setAnswers] = useState<Answers>(() => initialAnswers(state));
  const [error, setError] = useState<FormError | null>(null);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [reading, startReading] = useTransition();

  // What the server is last known to hold: from the latest read, or from our own save since.
  const [known, setKnown] = useState(() => initialAnswers(state));
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    const server = initialAnswers(state);
    setSeen(state);
    setKnown(server);
    setAnswers((all) => ({
      ...all,
      location: newer(all.location, known.location, server.location),
      branding: newer(all.branding, known.branding, server.branding),
    }));
  }

  const trialPlans = (plans ?? []).filter((plan) => plan.trialDays >= 1);

  function setLocation<K extends keyof Answers["location"]>(
    name: K,
    value: Answers["location"][K],
  ) {
    setAnswers((all) => ({ ...all, location: { ...all.location, [name]: value } }));
    clearField(
      name === "taxPercent" ? "taxBps" : name === "servicePercent" ? "serviceChargeBps" : name,
    );
  }
  function setBranding<K extends keyof Answers["branding"]>(
    name: K,
    value: Answers["branding"][K],
  ) {
    setAnswers((all) => ({ ...all, branding: { ...all.branding, [name]: value } }));
    clearField(name === "primary" ? "brandPrimary" : name === "accent" ? "brandAccent" : name);
  }
  function clearField(name: string) {
    setError((current) => {
      if (!current?.fieldErrors) return current;
      const rest = { ...current.fieldErrors };
      delete rest[name];
      return { ...current, fieldErrors: rest };
    });
  }

  function go(next: View) {
    setError(null);
    setView(next);
    // Offline a refresh would end on the browser's error page.
    if (navigator.onLine) startReading(() => router.refresh());
  }
  const back = () => go(VIEWS[Math.max(VIEWS.indexOf(view) - 1, 0)]!);

  function advance(from: View) {
    go(VIEWS[Math.min(VIEWS.indexOf(from) + 1, VIEWS.length - 1)]!);
  }

  /** Runs one action. `ok` moves on; a refusal shows its message and keeps the answers. */
  function run(
    action: () => Promise<{ ok: true; step?: OnboardingStep } | { ok: false; error: FormError }>,
    from: View,
  ) {
    if (pending || reading || done) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) advance(from);
        else setError(result.error);
      } catch {
        setError({ code: "unavailable" });
      }
    });
  }

  function saveLocation() {
    const input = {
      orgId: state.orgId,
      name: answers.location.name,
      address: answers.location.address,
      timezone: answers.location.timezone,
      taxBps: percentToBps(answers.location.taxPercent),
      serviceChargeBps: percentToBps(answers.location.servicePercent),
      taxOnService: answers.location.taxOnService,
    };
    const parsed = locationSchema.safeParse(input);
    if (!parsed.success)
      return setError({ code: "validation", fieldErrors: fieldErrorsOf(parsed.error) });
    const sent = answers.location;
    run(async () => {
      const result = await saveOnboardingLocation(input);
      if (!result.ok) return result;
      setKnown((k) => ({ ...k, location: sent }));
      return { ok: true, step: result.data.step };
    }, "location");
  }

  function brandingInput(skip: boolean): FormData {
    const data = new FormData();
    data.set("orgId", state.orgId);
    if (skip) {
      data.set("skip", "true");
      return data;
    }
    data.set("brandPrimary", answers.branding.primary.trim());
    data.set("brandAccent", answers.branding.accent.trim());
    if (answers.branding.logo) data.set("logo", answers.branding.logo);
    return data;
  }

  function saveBranding(skip: boolean) {
    if (!skip) {
      const fieldErrors: Record<string, string[]> = {};
      const { primary, accent, logo } = answers.branding;
      if (primary.trim() !== "" && !COLOR.test(primary.trim()))
        fieldErrors.brandPrimary = ["onboarding.color.invalid"];
      if (accent.trim() !== "" && !COLOR.test(accent.trim()))
        fieldErrors.brandAccent = ["onboarding.color.invalid"];
      if (logo) {
        // A request over 2 MB is refused before the action runs, so check here (branding contract).
        if (logo.size === 0) fieldErrors.logo = ["onboarding.logo.invalid"];
        else if (logo.size > LOGO_MAX_BYTES) fieldErrors.logo = ["onboarding.logo.too_large"];
        else if (!(LOGO_TYPES as readonly string[]).includes(logo.type))
          fieldErrors.logo = ["onboarding.logo.type"];
      }
      if (Object.keys(fieldErrors).length > 0) return setError({ code: "validation", fieldErrors });
    }
    const sent = answers.branding;
    run(async () => {
      const result = await saveOnboardingBranding(brandingInput(skip));
      if (!result.ok) return result;
      // The logo is a file to upload, not a stored value.
      if (!skip) setKnown((k) => ({ ...k, branding: { ...sent, logo: null } }));
      return { ok: true, step: result.data.step };
    }, "branding");
  }

  function finish() {
    if (pending || reading || done) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await completeOnboarding({
          orgId: state.orgId,
          ...(answers.packageKey ? { packageKey: answers.packageKey } : {}),
        });
        if (result.ok) {
          setDone(true); // keep the button busy until the page changes
          router.push(`/app/${encodeURIComponent(state.slug)}`);
        } else setError(result.error);
      } catch {
        setError({ code: "unavailable" });
      }
    });
  }

  const fieldError = (name: string): string | undefined => {
    const key = error?.fieldErrors?.[name]?.[0];
    return key ? t(key) : undefined;
  };
  const formKey = error?.fieldErrors?.form?.[0];
  const bannerCode = error && error.code !== "validation" ? error.code : null;
  const retryable = bannerCode === "unavailable" || bannerCode === "unknown";
  const retry =
    view === "location" ? saveLocation : view === "branding" ? () => saveBranding(false) : finish;
  const banner =
    formKey || bannerCode ? (
      <ErrorState
        title={formKey ? t(formKey) : t(`error.${bannerCode}`)}
        retryLabel={retryable ? t("common.retry") : undefined}
        onRetry={retryable ? retry : undefined}
        retrying={pending}
      />
    ) : null;

  const submit = (action: () => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    action();
  };
  const backButton =
    view !== "location" ? (
      <Button type="button" variant="ghost" size="lg" onClick={back} disabled={pending}>
        {t("onboarding.back")}
      </Button>
    ) : null;

  const location = answers.location;
  const branding = answers.branding;
  const chosenPlan = trialPlans.find((plan) => plan.key === answers.packageKey);

  let body: ReactNode;
  if (view === "location") {
    body = (
      <form
        method="post"
        onSubmit={submit(saveLocation)}
        noValidate
        className="flex flex-col gap-6"
      >
        <Section title={t("onboarding.location.title")} intro={t("onboarding.location.intro")} />
        <div className="flex flex-col gap-4">
          <Field label={t("onboarding.field.location_name")} error={fieldError("name")} required>
            <Input
              name="name"
              value={location.name}
              onChange={(e) => setLocation("name", e.target.value)}
            />
          </Field>
          <Field
            label={`${t("onboarding.field.address")} (${t("onboarding.field.optional")})`}
            error={fieldError("address")}
          >
            <Textarea
              name="address"
              autoComplete="street-address"
              rows={3}
              value={location.address}
              onChange={(e) => setLocation("address", e.target.value)}
            />
          </Field>
          <Field label={t("onboarding.field.timezone")} error={fieldError("timezone")}>
            <TimezoneSelect
              name="timezone"
              value={location.timezone}
              onChange={(v) => setLocation("timezone", v)}
            />
          </Field>
          <Field
            label={t("onboarding.field.tax")}
            helper={t("onboarding.field.tax_helper")}
            error={fieldError("taxBps")}
          >
            <Input
              name="tax"
              inputMode="decimal"
              numeric
              suffix="%"
              value={location.taxPercent}
              onChange={(e) => setLocation("taxPercent", e.target.value)}
            />
          </Field>
          <Field
            label={t("onboarding.field.service")}
            helper={t("onboarding.field.service_helper")}
            error={fieldError("serviceChargeBps")}
          >
            <Input
              name="service"
              inputMode="decimal"
              numeric
              suffix="%"
              value={location.servicePercent}
              onChange={(e) => setLocation("servicePercent", e.target.value)}
            />
          </Field>
          <Checkbox
            name="taxOnService"
            label={t("onboarding.field.tax_on_service")}
            checked={location.taxOnService}
            onChange={(e) => setLocation("taxOnService", e.target.checked)}
          />
        </div>
        {banner}
        <Button type="submit" size="lg" loading={pending || reading} className="w-full">
          {t("onboarding.continue")}
        </Button>
      </form>
    );
  } else if (view === "branding") {
    body = (
      <form
        method="post"
        onSubmit={submit(() => saveBranding(false))}
        noValidate
        className="flex flex-col gap-6"
      >
        <Section title={t("onboarding.branding.title")} intro={t("onboarding.branding.intro")} />
        <div className="flex flex-col gap-4">
          <Field
            label={t("onboarding.branding.primary")}
            helper={t("onboarding.branding.color_helper")}
            error={fieldError("brandPrimary")}
          >
            <Input
              name="brandPrimary"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="#RRGGBB"
              value={branding.primary}
              onChange={(e) => setBranding("primary", e.target.value)}
            />
          </Field>
          <Field
            label={t("onboarding.branding.accent")}
            helper={t("onboarding.branding.color_helper")}
            error={fieldError("brandAccent")}
          >
            <Input
              name="brandAccent"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="#RRGGBB"
              value={branding.accent}
              onChange={(e) => setBranding("accent", e.target.value)}
            />
          </Field>
          <Field
            label={t("onboarding.branding.logo")}
            helper={t("onboarding.branding.logo_helper")}
            error={fieldError("logo")}
          >
            <Input
              name="logo"
              type="file"
              accept={LOGO_TYPES.join(",")}
              onChange={(e) => setBranding("logo", e.target.files?.[0] ?? null)}
            />
          </Field>
          {branding.logo ? (
            <p className="text-body-sm text-text-secondary">
              {t("onboarding.branding.logo_chosen", { name: branding.logo.name })}
            </p>
          ) : state.branding.logoUrl ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- the restaurant's own logo, from storage */}
              <img
                src={state.branding.logoUrl}
                alt={t("onboarding.branding.logo_current")}
                className="size-16 rounded-md border border-border object-contain"
              />
              <span className="text-body-sm text-text-secondary">
                {t("onboarding.branding.logo_current")}
              </span>
            </div>
          ) : null}
        </div>
        {banner}
        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Button type="submit" size="lg" loading={pending || reading} className="sm:flex-1">
            {t("onboarding.continue")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={pending}
            onClick={() => saveBranding(true)}
          >
            {t("onboarding.skip")}
          </Button>
          {backButton}
        </div>
      </form>
    );
  } else {
    body = (
      <form method="post" onSubmit={submit(finish)} noValidate className="flex flex-col gap-6">
        <Section title={t("onboarding.plan.title")} intro={t("onboarding.plan.intro")} />
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">{t("onboarding.plan.choose")}</legend>
          <Radio
            name="package"
            value=""
            label={t("onboarding.plan.keep")}
            helper={t("onboarding.plan.keep_description")}
            checked={answers.packageKey === ""}
            onChange={() => setAnswers((all) => ({ ...all, packageKey: "" }))}
          />
          {trialPlans.map((plan) => (
            <Radio
              key={plan.key}
              name="package"
              value={plan.key}
              label={plan.name}
              helper={plan.description ?? undefined}
              checked={answers.packageKey === plan.key}
              onChange={() => setAnswers((all) => ({ ...all, packageKey: plan.key }))}
            />
          ))}
          {fieldError("packageKey") ? (
            <p role="alert" className="text-body-sm text-danger-700">
              {fieldError("packageKey")}
            </p>
          ) : null}
        </fieldset>
        {plans === null ? (
          <p className="text-body-sm text-text-secondary">{t("onboarding.plan.none")}</p>
        ) : null}
        {state.plan?.trialEndsAt && !chosenPlan ? (
          <p className="text-body-sm text-text-secondary">
            {t("onboarding.plan.trial_ends", {
              date: date(state.plan.trialEndsAt, location.timezone, "date"),
            })}{" "}
            {t("onboarding.plan.trial_note")}
          </p>
        ) : (
          <p className="text-body-sm text-text-secondary">{t("onboarding.plan.trial_note")}</p>
        )}
        {banner}
        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Button
            type="submit"
            variant="spotlight"
            size="lg"
            loading={pending || reading || done}
            className="sm:flex-1"
          >
            {t("onboarding.finish")}
          </Button>
          {backButton}
        </div>
      </form>
    );
  }

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-h2 text-text">{t("onboarding.wizard.title", { name: state.name })}</h1>
        <p className="text-body text-text-secondary">{t("onboarding.wizard.subtitle")}</p>
      </div>
      <StepIndicator current={view as WizardStep} />
      {body}
    </Card>
  );
}

function Section({ title, intro }: { title: string; intro: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-h3 text-text">{title}</h2>
      <p className="text-body text-text-secondary">{intro}</p>
    </div>
  );
}
