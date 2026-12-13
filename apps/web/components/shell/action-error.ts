import type { ActionError } from "@/lib/auth/result";
import { messages } from "@/messages";

const hasMessage = (key: string) => key in messages.en;

/**
 * The message key to show for a failed action. A form-level or field-level key from the server wins
 * (they are all translated), then the code's own text. Never a raw code and never server text.
 */
export function errorMessageKey(error: ActionError): string {
  const keys = Object.values(error.fieldErrors ?? {}).flat();
  const specific = error.fieldErrors?.form?.[0] ?? keys[0];
  if (specific && hasMessage(specific)) return specific;
  const byCode = `error.${error.code}`;
  return hasMessage(byCode) ? byCode : "error.unknown";
}

/** The first known message key of one field. */
export function fieldMessageKey(error: ActionError, field: string): string | undefined {
  const key = error.fieldErrors?.[field]?.[0];
  return key && hasMessage(key) ? key : undefined;
}
