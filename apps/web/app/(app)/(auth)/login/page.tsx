import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgetOnLeave } from "../_components/forget-on-leave";
import { AuthLoading } from "../_components/auth-chrome";
import { first, linkErrorFrom, SignedOutOnly } from "../_components/gate";
import { LoginForm } from "../_components/login-form";
import { getTranslate } from "@/components/i18n/server";

async function Content({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const query = await searchParams;
  const next = first(query.next);
  return (
    <SignedOutOnly next={next}>
      <ForgetOnLeave>
        <LoginForm next={next} linkError={linkErrorFrom(query.error)} />
      </ForgetOnLeave>
    </SignedOutOnly>
  );
}

/** Each screen has its own title, so a screen reader and the tab say where the user is (WCAG 2.4.2). The layout adds " · Restomate". */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslate();
  return { title: t("auth.screen.login.title") };
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<AuthLoading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
