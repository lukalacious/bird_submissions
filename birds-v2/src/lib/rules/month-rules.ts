/**
 * Bird cap and elimination threshold for one month.
 *
 * A month with its own cap and no threshold of its own needs that cap, as in
 * v1: a 30-day month capped at 30 must not demand the season's 31. The
 * threshold can never exceed the cap, or nobody could be safe without a joker.
 */
export function resolveMonthRules(
  season: { maxBirdsPerPeriod: number; eliminationThreshold: number },
  monthly: { maxBirdsPerPeriod: number; eliminationThreshold: number | null } | null
): { maxBirds: number; eliminationThreshold: number } {
  const maxBirds = monthly?.maxBirdsPerPeriod ?? season.maxBirdsPerPeriod;
  const threshold = monthly ? (monthly.eliminationThreshold ?? monthly.maxBirdsPerPeriod) : season.eliminationThreshold;
  return { maxBirds, eliminationThreshold: Math.min(threshold, maxBirds) };
}

/**
 * Bird cap and threshold for one period of a season.
 *
 * MONTHLY: exactly resolveMonthRules (season values, per-month overrides).
 * WEEKLY: the season values are per full week. A partial week (the first and
 * last of the season) is pro-rated by its days, so with 7 a week, Fri 1 – Sun
 * 3 Jan needs 3. Per-month overrides don't apply to weeks.
 */
export function resolvePeriodRules(input: {
  kind: "MONTHLY" | "WEEKLY";
  season: { maxBirdsPerPeriod: number; eliminationThreshold: number };
  /** MONTHLY only: this month's override row */
  monthly?: { maxBirdsPerPeriod: number; eliminationThreshold: number | null } | null;
  /** WEEKLY only: days in this week (1–7) */
  days?: number;
}): { maxBirds: number; eliminationThreshold: number } {
  if (input.kind === "MONTHLY") return resolveMonthRules(input.season, input.monthly ?? null);
  const share = Math.min(7, Math.max(1, input.days ?? 7)) / 7;
  const maxBirds = Math.max(1, Math.round(input.season.maxBirdsPerPeriod * share));
  const threshold = Math.round(input.season.eliminationThreshold * share);
  return { maxBirds, eliminationThreshold: Math.min(threshold, maxBirds) };
}
