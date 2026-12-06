/**
 * True while the Terms and Privacy text is a draft (PLAN §14, 2026-12-05 and 2026-12-06): the pages
 * show a draft notice and are `noindex`. Set it to `false` only when the project owner has approved
 * the text (M1-LD-02), and replace the drafts in `messages/*.json` with that text in the same change.
 */
export const LEGAL_DRAFT = true;

export const TERMS_SECTIONS = [
  "service",
  "accounts",
  "content",
  "use",
  "payments",
  "changes",
  "contact",
] as const;

export const PRIVACY_SECTIONS = [
  "collect",
  "guests",
  "use",
  "processors",
  "cards",
  "rights",
  "cookies",
  "contact",
] as const;
