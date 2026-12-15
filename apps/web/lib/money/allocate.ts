/**
 * Shares `total` in proportion to `weights`, in whole units that add up to `total` exactly. The
 * units left over after rounding down go to the largest remainders, and to the earlier share on a
 * tie. A share never exceeds its weight when `total` is at most the sum of the weights.
 *
 * Expects total >= 0 and weights >= 0, with total = 0 if every weight is 0.
 */
export function allocate(total: bigint, weights: bigint[]): bigint[] {
  const zero = BigInt(0);
  const sum = weights.reduce((a, b) => a + b, zero);
  if (sum === zero) return weights.map(() => zero);

  const shares = weights.map((weight) => (total * weight) / sum);
  const remainders = weights.map((weight) => (total * weight) % sum);
  let left = total - shares.reduce((a, b) => a + b, zero);
  const order = weights
    .map((_, i) => i)
    .sort((a, b) =>
      remainders[a] === remainders[b] ? a - b : remainders[a] > remainders[b] ? -1 : 1,
    );
  for (const i of order) {
    if (left === zero) break;
    shares[i] += BigInt(1);
    left -= BigInt(1);
  }
  return shares;
}
