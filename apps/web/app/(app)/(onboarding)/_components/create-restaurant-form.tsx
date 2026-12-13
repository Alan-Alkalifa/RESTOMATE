"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { checkSlug, createOrganization } from "@/lib/actions/organization/actions";
import {
  createOrganizationSchema,
  isValidSlug,
  normalizeSlug,
  type SlugReason,
} from "@/lib/actions/organization/schemas";

/** The restaurant exists after this step; its location, branding and plan are the setup wizard. */
const afterCreate = (slug: string) => `/onboarding/${encodeURIComponent(slug)}`;
const SLUG_DEBOUNCE_MS = 400;
const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN;

/** "Nasi Kita & Co" becomes "nasi-kita-co". Only a suggestion; the user can change it. */
function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

type SlugState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "available" }
  | { status: "unavailable"; reason: SlugReason }
  | { status: "unchecked" };

const SLUG_MESSAGE: Record<SlugReason, string> = {
  SLUG_INVALID: "org.slug.invalid",
  SLUG_RESERVED: "org.slug.reserved",
  SLUG_TAKEN: "org.slug.taken",
};

type Values = { name: string; slug: string };

/**
 * What the user typed into the server's HTML before React took over (BUG-005). Hydration leaves it
 * in the controls while the state still holds the defaults, so the next render would erase it.
 */
function readTypedEarly(form: HTMLFormElement): Partial<Values> {
  const typed: Partial<Values> = {};
  for (const key of ["name", "slug"] as const) {
    const control = form.elements.namedItem(key);
    if (control instanceof HTMLInputElement && control.value !== "") typed[key] = control.value;
  }
  return typed;
}

type FormError = { code: string; fieldErrors?: Record<string, string[]> };

export function CreateRestaurantForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [values, setValues] = useState<Values>({ name: "", slug: "" });
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugState, setSlugState] = useState<SlugState>({ status: "idle" });
  const [error, setError] = useState<FormError | null>(null);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Before any other render: take over what is already in the controls.
  useLayoutEffect(() => {
    if (!formRef.current) return;
    const typed = readTypedEarly(formRef.current);
    if (Object.keys(typed).length === 0) return;
    if (typed.slug !== undefined) setSlugEdited(true);
    else if (typed.name !== undefined) typed.slug = slugify(typed.name);
    setValues((all) => ({ ...all, ...typed }));
  }, []);

  const slug = normalizeSlug(values.slug);

  // Live check: a local check first (no request for an obviously bad address), then the server's answer.
  useEffect(() => {
    if (slug === "" || !isValidSlug(slug)) return;
    let current = true;
    const timer = setTimeout(async () => {
      setSlugState({ status: "checking" });
      try {
        const result = await checkSlug(slug);
        if (!current) return;
        if (!result.ok) setSlugState({ status: "unchecked" });
        else if (result.data.available) setSlugState({ status: "available" });
        else setSlugState({ status: "unavailable", reason: result.data.reason ?? "SLUG_INVALID" });
      } catch {
        if (current) setSlugState({ status: "unchecked" });
      }
    }, SLUG_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [slug]);

  function set<K extends keyof Values>(name: K, value: Values[K]) {
    setValues((all) => ({ ...all, [name]: value }));
    setError((current) => {
      if (!current?.fieldErrors) return current;
      const rest = { ...current.fieldErrors };
      delete rest[name];
      return { ...current, fieldErrors: rest };
    });
  }

  function onName(name: string) {
    setValues((all) => ({ ...all, name, slug: slugEdited ? all.slug : slugify(name) }));
    setSlugState({ status: "idle" });
  }

  function onSlug(raw: string) {
    setSlugEdited(true);
    set("slug", raw);
    setSlugState({ status: "idle" });
  }

  function payload() {
    return { name: values.name, slug: values.slug };
  }

  function submit() {
    if (pending || done) return;
    const input = payload();
    const parsed = createOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
      }
      setError({ code: "validation", fieldErrors });
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await createOrganization(input);
        if (result.ok) {
          setDone(true); // keep the button busy until the page changes
          router.push(afterCreate(result.data.slug));
        } else setError(result.error);
      } catch {
        setError({ code: "unavailable" });
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  const fieldError = (name: string): string | undefined => {
    const key = error?.fieldErrors?.[name]?.[0];
    return key ? t(key) : undefined;
  };

  // A message under the address: the server's refusal, else the live check, else a hint.
  const slugMessage = (() => {
    const own = fieldError("slug");
    if (own) return { error: own };
    if (slug !== "" && !isValidSlug(slug)) return { error: t("org.slug.invalid") };
    if (slugState.status === "unavailable") return { error: t(SLUG_MESSAGE[slugState.reason]) };
    return {};
  })();
  const slugHelper =
    slugState.status === "checking"
      ? t("onboarding.slug.checking")
      : slugState.status === "available"
        ? t("onboarding.slug.available")
        : slugState.status === "unchecked"
          ? t("onboarding.slug.unchecked")
          : t("onboarding.field.slug_helper");

  const formKey = error?.fieldErrors?.form?.[0];
  const bannerCode = error && error.code !== "validation" ? error.code : null;
  const showBanner = formKey || bannerCode;
  const retryable = bannerCode === "unavailable" || bannerCode === "unknown";

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-h2 text-text">{t("onboarding.title")}</h1>
        <p className="text-body text-text-secondary">{t("onboarding.subtitle")}</p>
      </div>
      <form
        ref={formRef}
        method="post"
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-6"
      >
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-h3 text-text">{t("onboarding.section.restaurant")}</legend>
          <Field label={t("onboarding.field.name")} error={fieldError("name")} required>
            <Input
              name="name"
              autoComplete="organization"
              autoFocus
              value={values.name}
              onChange={(event) => onName(event.target.value)}
            />
          </Field>
          <Field
            label={t("onboarding.field.slug")}
            helper={slugHelper}
            error={slugMessage.error}
            required
          >
            <Input
              name="slug"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              suffix={ROOT_DOMAIN ? `.${ROOT_DOMAIN}` : undefined}
              value={values.slug}
              onChange={(event) => onSlug(event.target.value)}
            />
          </Field>
        </fieldset>

        {showBanner ? (
          <ErrorState
            title={formKey ? t(formKey) : t(`error.${bannerCode}`)}
            retryLabel={retryable ? t("common.retry") : undefined}
            onRetry={retryable ? submit : undefined}
            retrying={pending}
          />
        ) : null}
        <Button type="submit" size="lg" loading={pending || done} className="w-full">
          {t("onboarding.submit")}
        </Button>
      </form>
    </Card>
  );
}
