import type { Metadata } from "next";
import { Suspense } from "react";
import { getPublicSettings } from "@/lib/actions/platform/settings/read";
import { ForgetOnLeave } from "../_components/forget-on-leave";
import { AuthLoading } from "../_components/auth-chrome";
import { first, SignedOutOnly } from "../_components/gate";
import { isInvitationPath } from "../_components/invitation";
import { SignupClosed } from "../_components/signup-closed";
import { SignupForm } from "../_components/signup-form";
import { getTranslate } from "@/components/i18n/server";

async function Content({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  const next = first((await searchParams).next);
  // While signup is off, only someone coming from an invitation gets the form. The server enforces
  // the switch either way; this decides what to draw.
  const { signupEnabled } = await getPublicSettings();
  const closed = !signupEnabled && !isInvitationPath(next);
  return (
    <SignedOutOnly next={next}>
      {closed ? (
        <SignupClosed next={next} />
      ) : (
        <ForgetOnLeave>
          <SignupForm next={next} />
        </ForgetOnLeave>
      )}
    </SignedOutOnly>
  );
}

/** Each screen has its own title, so a screen reader and the tab say where the user is (WCAG 2.4.2). The layout adds " · Restomate". */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslate();
  return { title: t("auth.screen.signup.title") };
}

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <Suspense fallback={<AuthLoading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
