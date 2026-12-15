import { useState } from "react";

/**
 * Starts a form again when the server holds something new: `stored` is the saved value as a string,
 * `reset` puts it into the fields. Use this instead of `key`, which would remount the whole form and
 * drop its "Saved." with it (BUG-024, BUG-026). It runs during render, so `reset` may only set state.
 */
export function useResetOnChange(stored: string, reset: () => void) {
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    reset();
  }
}
