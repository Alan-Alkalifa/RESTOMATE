import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { FreshOnReturn } from "@/components/shell/fresh-on-return";
import { getOnboardingState } from "@/lib/actions/onboarding/actions";
import { getPublicPackages } from "@/lib/actions/public/packages";
import { loginUrl } from "@/lib/auth";
import { OnboardingLoading } from "../../_components/chrome";
import { LoadFailed } from "../../_components/notices";
import { Wizard } from "../../_components/wizard";

/**
 * Setup after the restaurant exists: location, branding, plan. It reads where setup stopped, so a
 * visit after a reload, another device or days later picks up at the step still to do. Done: go to
 * the restaurant.
 */
async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const [result, plans] = await Promise.all([
    getOnboardingState({ orgSlug: slug }),
    getPublicPackages(),
  ]);
  if (!result.ok) {
    switch (result.error.code) {
      case "unauthenticated":
        redirect(loginUrl(`/onboarding/${encodeURIComponent(slug)}`));
      case "no_membership":
        notFound();
      case "forbidden":
      case "org_suspended":
      case "member_deactivated":
        redirect(`/app/${encodeURIComponent(slug)}`);
      default:
        return <LoadFailed />;
    }
  }
  if (result.data.step === "done") redirect(`/app/${encodeURIComponent(slug)}`);
  // Browser back and forward show the kept wizard: read the saved values again then, too.
  return (
    <FreshOnReturn>
      <Wizard state={result.data} plans={plans} />
    </FreshOnReturn>
  );
}

export default function OnboardingPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<OnboardingLoading />}>
      <Content params={params} />
    </Suspense>
  );
}
