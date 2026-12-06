import { formatMoney } from "@/lib/money";

/** IDR goes through `lib/money`; another currency shows its code and the whole number. */
export function formatPrice(amount: number, currency: string): string {
  return currency === "IDR" ? formatMoney(amount) : `${currency} ${amount}`;
}
