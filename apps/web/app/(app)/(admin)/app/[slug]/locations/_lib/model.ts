import type { ManagedLocation } from "@/lib/actions/locations/actions";
import type { ActionError } from "@/lib/auth/result";
import { messages } from "@/messages";

const hasMessage = (key: string) => key in messages.en;

/** Active locations count toward the plan; a deactivated one does not. */
export function activeCount(locations: Pick<ManagedLocation, "isActive">[]): number {
  return locations.filter((l) => l.isActive).length;
}

/** The message for a failed action: a field or form key from the server, else the code's own text. */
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
