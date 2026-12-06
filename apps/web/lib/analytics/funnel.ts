import { captureServerEvent } from "./server";

/*
 * The signup funnel (M1-BE-09): signup_completed -> onboarding_step_completed ->
 * onboarding_completed -> trial_started. Every event's distinct ID is the Supabase user ID, so
 * PostHog can join the steps; once there is an organization its ID is the group. No identify(), no
 * person properties, and nothing about the person or the restaurant but those IDs.
 * Call one only when the database says the transition happened. Nothing here throws or waits.
 */

type Member = { userId: string; orgId: string };

/** Whole seconds since a database time. NaN when it can't be told, which is never sent. */
function secondsBetween(from: string, to: Date): number {
  // The app's clock can be a little behind the database's.
  return Math.max(0, Math.round((to.getTime() - Date.parse(from)) / 1000));
}

export function trackSignupCompleted(signup: { userId: string; locale: "en" | "id" }): void {
  captureServerEvent({ userId: signup.userId, once: { key: signup.userId } }, "signup_completed", {
    locale: signup.locale,
  });
}

/** `startedAt` is when the restaurant was created, where onboarding starts. */
export function trackOnboardingStep(
  member: Member,
  step: "location" | "branding" | "plan",
  startedAt: string,
): void {
  captureServerEvent(
    {
      userId: member.userId,
      organizationId: member.orgId,
      once: { key: `${member.orgId}:${step}` },
    },
    "onboarding_step_completed",
    { step, duration_seconds: secondsBetween(startedAt, new Date()) },
  );
}

/** Onboarding is complete, and with it the trial of the chosen package (if it hasn't ended). */
export function trackOnboardingCompleted(
  member: Member,
  done: {
    packageKey: string;
    startedAt: string;
    completedAt: string;
    trialEndsAt: string | null;
  },
): void {
  const at = new Date(done.completedAt);
  const who = {
    userId: member.userId,
    organizationId: member.orgId,
    once: { key: member.orgId, at },
  };
  captureServerEvent(who, "onboarding_completed", {
    package_key: done.packageKey,
    duration_seconds: secondsBetween(done.startedAt, at),
  });
  if (done.trialEndsAt && Date.parse(done.trialEndsAt) > at.getTime()) {
    // 1 ms later, so an ordered funnel has it after onboarding_completed.
    const next = { ...who, once: { key: member.orgId, at: new Date(at.getTime() + 1) } };
    captureServerEvent(next, "trial_started", { package_key: done.packageKey });
  }
}
