"use client";

import Link from "next/link";
import { useI18n } from "@/components/i18n/provider";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { AuthHeading } from "./form-parts";

/**
 * Shown on `/signup` while a platform admin has public signup off. The form is not drawn at all.
 * Someone who arrives from an invitation does not see this page: see `isInvitationPath`.
 */
export function SignupClosed({ next }: { next?: string }) {
  const { t } = useI18n();
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : "/login";
  return (
    <Card className="flex flex-col gap-5">
      <AuthHeading
        title={t("auth.screen.signup_closed.title")}
        subtitle={t("auth.screen.signup_closed.description")}
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Link href={loginHref} className={buttonClasses({ variant: "primary" })}>
          {t("auth.screen.signup_closed.login")}
        </Link>
        <Link href="/" className={buttonClasses({ variant: "ghost" })}>
          {t("auth.screen.signup_closed.home")}
        </Link>
      </div>
    </Card>
  );
}
