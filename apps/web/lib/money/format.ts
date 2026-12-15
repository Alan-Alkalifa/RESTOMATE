/**
 * Formats whole rupiah as `Rp 25.000`, in both languages. A negative amount (a discount or a
 * refund) is `−Rp 5.000`, with the minus sign U+2212.
 * Not Intl: it puts U+00A0 after `Rp`, and its output can differ between server and browser ICU
 * versions, which breaks hydration.
 */
export function formatMoney(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError("amount must be a safe integer");
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+$)/g, ".");
  return `${amount < 0 ? "\u2212" : ""}Rp ${digits}`;
}
