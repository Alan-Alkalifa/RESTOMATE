import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgetOnLeave } from "../_components/forget-on-leave";
import { AuthLoading } from "../_components/auth-chrome";
import { ForgotForm } from "../_components/forgot-form";
import { linkErrorFrom, SignedOutOnly } from "../_components/gate";
import { getTranslate } from "@/components/i18n/server";

async function Content({
  searchParams,
}: {
  searchParams: PageProps<"/forgot-password">["searchParams"];
}) {
  const query = await searchParams;
  return (
    <SignedOutOnly>
      <ForgetOnLeave>
        <ForgotForm linkError={linkErrorFrom(query.error)} />
      </ForgetOnLeave>
    </SignedOutOnly>
  );
}

/** Each screen has its own title, so a screen reader and the tab say where the user is (WCAG 2.4.2). The layout adds " · Restomate". */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslate();
  return { title: t("auth.screen.forgot.title") };
}

export default function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  return (
    <Suspense fallback={<AuthLoading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
