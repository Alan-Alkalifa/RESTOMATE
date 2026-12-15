# Onboarding contract

The signup flow after the account exists (PROJECT 5.2 steps 2 to 7, M1-BE-02): restaurant, first
location, branding, plan. Result and code conventions are in [README.md](./README.md).

> Status: final for M1.

Import actions from `@/lib/actions/onboarding/actions`; schemas, limits and types from
`@/lib/actions/onboarding/schemas` (safe in a client component).

## Steps

| Screen                       | Stored step when done | Action                                                      | Permission          | Can skip |
| ---------------------------- | --------------------- | ----------------------------------------------------------- | ------------------- | -------- |
| Restaurant name and address  | `location`            | `createOrganization` ([organization.md](./organization.md)) | signed in           | no       |
| First location               | `branding`            | `saveOnboardingLocation`                                    | `locations.manage`  | no       |
| Logo and colors              | `plan`                | `saveOnboardingBranding`                                    | `settings.branding` | yes      |
| Plan, or keep the free trial | `done`                | `completeOnboarding`                                        | `billing.manage`    | no       |

The Owner, who creates the restaurant, holds all three permissions.

**Quick start (PROJECT 5.2 step 5, sample menu and tables) is not part of onboarding yet.** It needs
menu and tables, so it comes with M2. Show no step for it.

## Resume rules

- `step` is the step **still to do**: `location`, `branding`, `plan` or `done`. It only moves
  forward.
- A user with no organization (`listMyOrganizations` is empty) is at the first screen. Right after
  `createOrganization` the step is `location`.
- Read `getOnboardingState` on load: open the screen for `step`, and prefill from the other fields.
- Going back and saving an earlier screen changes its data and leaves `step` where it is. Branding
  can't be saved while the step is `location`; the plan can't be chosen before `plan`.
- Every action is safe to submit twice. A failed step changes nothing.
- `done`: go to the restaurant admin. Organizations from before M1 are `done`.

## `getOnboardingState(input)`

`input`: exactly one of `orgId` (uuid) or `orgSlug`. Any active member. Read it inside `<Suspense>`.

```ts
type OnboardingState = {
  orgId: string;
  slug: string;
  name: string;
  step: "location" | "branding" | "plan" | "done";
  completedAt: string | null;
  location: {
    name: string;
    address: string | null;
    timezone: string;
    currency: string;
    taxBps: number;
    serviceChargeBps: number;
    taxOnService: boolean;
    taxInclusive: boolean;
  } | null; // null only when the member reaches no location
  branding: { brandPrimary: string | null; brandAccent: string | null; logoUrl: string | null };
  plan: { packageKey: string; status: string; trialEndsAt: string | null } | null;
};
```

`plan.packageKey` is the starting trial package until another is chosen; it is usually **not** in
`getPublicPackages()`. `plan` is null only without a running subscription.

**Errors:** `validation` (`orgId: ["onboarding.org.invalid"]`), the access errors, `unavailable`.

## `saveOnboardingLocation(input)`

Input: the fields, rules and `location.*` message keys of [locations.md](./locations.md)
(`locationSchema`). It edits the location `createOrganization` made and moves the step to
`branding`, in one transaction. It **replaces** every field with what is sent, so send the whole
form. `taxInclusive` is stored only (see locations.md): don't offer it yet.

It does not call `createLocation`, which would add a second location. Its database function
`onboarding_save_location` runs `save_first_location` ([locations.md](./locations.md)) and moves the
step in the same transaction.

**Output:** `ok({ locationId, step })`. **Errors:** as `saveFirstLocation` in locations.md.

## `saveOnboardingBranding(input)`

A `FormData` (a file needs one).

| Field                | Type             | Rules and message keys                                                             |
| -------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `orgId` or `orgSlug` | string           | Exactly one. `onboarding.org.invalid`.                                             |
| `skip`               | boolean          | `"true"` moves on and ignores everything below. `onboarding.field.invalid`.        |
| `brandPrimary`       | string, optional | `#RRGGBB`. Blank clears it (default theme). `onboarding.color.invalid`.            |
| `brandAccent`        | string, optional | As `brandPrimary`.                                                                 |
| `logo`               | file, optional   | PNG, JPEG or WebP, at most `LOGO_MAX_BYTES` (1 MB). No file keeps the stored logo. |

Logo keys: `onboarding.logo.too_large`, `onboarding.logo.type` (another type, or the file's content
isn't what its type says), `onboarding.logo.invalid` (empty, or not a file).

Check size and type in the form with `brandingSchema` before sending: a request over **2 MB** is
refused by Next before the action runs, so it gets no `ActionResult`.

Colors are replaced by what is sent: prefill them from the state. There is no "remove logo" here.

**Output:** `ok({ step })`

| Code          | `fieldErrors`                         | When                                          |
| ------------- | ------------------------------------- | --------------------------------------------- |
| `conflict`    | `form: ["onboarding.step.not_ready"]` | The location step isn't done.                 |
| `validation`  | the keys above                        | An input rule.                                |
| `unavailable` | none                                  | The upload or the database failed. Try again. |

Plus `forbidden`, the access errors and `unknown`.

## `completeOnboarding(input)`

| Field                | Type             | Rules                                                                                          |
| -------------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| `orgId` or `orgSlug` | string           | Exactly one. `onboarding.org.invalid`.                                                         |
| `packageKey`         | string, optional | `PublicPackage.key` ([public.md](./public.md)). Blank: keep the free trial the restaurant has. |

- **Until billing exists (M6), only a package with a trial (`trialDays` of 1 or more) can be chosen
  in onboarding.** Don't offer the others on this screen; the action refuses them.
- Moves the trial to the chosen package. The trial **ends the package's `trialDays` after the
  restaurant was created**, not after this click, so choosing again can't lengthen it. No payment is taken.
- Marks onboarding complete and refreshes the org's package, so features and limits apply at once.
- After completion, the same choice (or blank) answers the same result. Another package is refused:
  changing plan later is billing (M6).

**Output:** `ok({ packageKey, trialEndsAt, completedAt })`

| Code                  | `fieldErrors`                                                                                   | When                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `validation`          | `packageKey: ["onboarding.package.unavailable"]`                                                | Not an active, public package (reload the list).                                                                                                                                                                                                                                                                                                                                                                                                       |
| `validation`          | `packageKey: ["onboarding.package.no_trial"]`                                                   | The package has no trial.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `feature_unavailable` | `form: ["org.plan_limit.staff"]` / `["org.plan_limit.locations"]` / `["org.plan_limit.tables"]` | The package is too small for what the org already has (open invitations count as staff; only **active** locations and **active** tables count; a null limit is unlimited). `org.plan_limit.tables` is new (M2-BE-18): add it to the en and id message files (suggested: "This plan allows fewer tables than you have. Deactivate some tables or choose a larger plan."). The choice is refused as a whole: the step and the package stay as they were. |
| `conflict`            | `form: ["onboarding.step.not_ready"]`                                                           | An earlier step isn't done.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `conflict`            | `form: ["onboarding.completed"]`                                                                | Already complete, with another plan.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `conflict`            | `form: ["onboarding.plan.not_trial"]`                                                           | The subscription is no longer a trial.                                                                                                                                                                                                                                                                                                                                                                                                                 |

Plus `forbidden`, the access errors, `unavailable` and `unknown`.

## `getSetupProgress(orgId)`

The dashboard's setup checklist (M1-BE-03). Import from `@/lib/actions/onboarding/setup-progress`;
the key list and types from `@/lib/actions/onboarding/setup-progress-keys` (safe in a client
component). Render it inside `<Suspense>`.

- **Input:** the org ID (a UUID; anything else is `validation`, `orgId: ["onboarding.org.invalid"]`).
- **Permission:** `staff.manage` (Owner and Manager by default).
- **Success:** `ok({ items, complete })`. `items` is always the five keys in this order: `menu`,
  `tables`, `qr_codes`, `invite_staff`, `test_order`. Each is `{ key, done, available }`. It is
  derived from real data on every read, never from a stored tick. `available: false` means the
  feature behind the item does not exist yet (`done` is then false): show it as "coming soon", not
  as a task. `complete` is true when every **available** item is done; hide the checklist then.
  When an item becomes available later, a complete restaurant can show the checklist again.
- **Done when:**
  - `menu`: a published, non-archived item in an active category.
  - `tables`: an active table.
  - `qr_codes`: the same as `tables`. Every active table gets its token automatically, and printing
    happens in the browser, so it can't be detected.
  - `invite_staff`: a second member, or an open (not accepted, revoked or expired) invitation.
  - `test_order`: not available until M3.

  These are facts about the restaurant: they don't depend on what the caller can see (such as
  `tables.view` or their locations).

- **Errors:** `validation`, the access errors, `forbidden`, `unavailable`, `unknown`.
- **Cache:** per user and org, 30 seconds. Refreshed when an invitation is made, resent, revoked or
  accepted; menu and table changes show on a read within the cache window.

## Analytics

The signup funnel (M1-BE-09) is sent from the server, after the database confirms the change:
`signup_completed` (`locale`), `onboarding_step_completed` (`step`: `location`, `branding`,
`plan`; `duration_seconds`), `onboarding_completed` (`package_key`, `duration_seconds`) and
`trial_started` (`package_key`). The distinct ID is the user ID and the group `organization` is the
org ID. Nothing else is sent: no email, name, slug or restaurant name. The frontend sends none of
these.

## Known limits

Accepted for M1.

- A blank `packageKey` keeps the trial the restaurant started with, whatever the default package
  holds. If the default package had `trialDays` 0, that trial would already be over. This is to be
  guarded in package admin (the default package must keep `trialDays` of 1 or more), not here.
- A trial counts from when the restaurant was created. Someone who finishes onboarding that many
  days later, or more, gets a trial that has ended. This is intended: resuming late can't lengthen a
  trial. How long a trial is, is a pricing decision for the project owner.

## Database

Migration `*_onboarding_rpcs.sql`: `onboarding_save_location`, `onboarding_save_branding` and
`onboarding_complete`, one per step. Security definer, execute for `authenticated` only, each checks
its permission. Columns and the `org-logos` bucket: [organization.md](./organization.md). A logo's
object name is `<org id>/<hash of the content>.<ext>`; a replaced or unsaved file is deleted.

**Audit:** `location.updated`, `organization.branding_updated`, `subscription.plan_chosen`,
`organization.onboarding_completed`. Ids only. **Rate limit:** none (members with the permission).
