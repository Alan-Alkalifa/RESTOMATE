/** A package's key, set by a platform admin. The same format as the database's check. */
const isPackageKey = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z][a-z0-9_]{1,31}$/.test(value);

/** Whole seconds, up to a year: a longer number could be a phone number, so it is not sent. */
const isSeconds = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 31_536_000;

/**
 * Every product event and its properties. A value is one of a closed list, or passes a narrow check
 * (a package key, a number of seconds), never free text: that is what keeps names, emails and
 * tokens out. Add a new event or property here first.
 */
export const EVENTS = {
  signup_completed: { locale: ["en", "id"] },
  onboarding_step_completed: {
    step: ["location", "branding", "plan"],
    duration_seconds: isSeconds,
  },
  onboarding_completed: { package_key: isPackageKey, duration_seconds: isSeconds },
  trial_started: { package_key: isPackageKey },
  organization_created: {},
  member_invited: { role: ["owner", "manager", "cashier", "waiter", "kitchen", "custom"] },
} as const;

export type EventName = keyof typeof EVENTS;

/** What a property accepts: a closed list, or a check. */
export type PropertyRule = readonly string[] | ((value: unknown) => boolean);

type ValueOf<Rule> = Rule extends readonly (infer V)[]
  ? V
  : Rule extends (value: unknown) => value is infer V
    ? V
    : never;

export type EventProperties<E extends EventName> = {
  [P in keyof (typeof EVENTS)[E]]: ValueOf<(typeof EVENTS)[E][P]>;
};

/** The properties argument exists only for events that have properties. */
export type EventArgs<E extends EventName> = keyof (typeof EVENTS)[E] extends never
  ? []
  : [properties: EventProperties<E>];
