import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FORGOT_PASSWORD_PATH, getCurrentUser } from "@/lib/auth";
import { ForgetOnLeave } from "../_components/forget-on-leave";
import { AuthLoading } from "../_components/auth-chrome";
import { ErrorPanel } from "../_components/error-panel";
import { ResetForm } from "../_components/reset-form";
import { getTranslate } from "@/components/i18n/server";

/** Needs the session the recovery link created. Without one, ask for a new link. */
async function Content() {
  const user = await getCurrentUser();
  if (user === null) redirect(FORGOT_PASSWORD_PATH);
  if (user === "unavailable") return <ErrorPanel />;
  return (
    <ForgetOnLeave>
      <ResetForm />
    </ForgetOnLeave>
  );
}

/** Each screen has its own title, so a screen reader and the tab say where the user is (WCAG 2.4.2). The layout adds " · Restomate". */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslate();
  return { title: t("auth.screen.reset.title") };
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <Content />
    </Suspense>
  );
}
