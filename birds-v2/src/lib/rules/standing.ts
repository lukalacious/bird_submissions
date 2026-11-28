import { planElimination, type JokerPeriod } from "./elimination";

/**
 * Where a player stands in a period (month or week) that hasn't closed yet:
 * what the period-end job would do if it ran on today's numbers. Built on the
 * same planElimination the job uses, so the forecast can't disagree with it.
 */

/** Consecutive periods with no birds, counting back from `period` to the period the player joined. */
export function emptyStreak(birdsInPeriod: (period: number) => number, period: number, joinedPeriod: number): number {
  let streak = 0;
  for (let p = period; p >= joinedPeriod && birdsInPeriod(p) === 0; p--) streak++;
  return streak;
}

export type Standing =
  | { kind: "out"; eliminationPeriod: number | null }
  /** first period on record: it doesn't count towards elimination */
  | { kind: "exempt" }
  | { kind: "safe" }
  | { kind: "covered"; shortfall: number }
  | { kind: "at-risk"; shortfall: number; reason: "not-enough-jokers" | "empty-periods"; birdsToSafety: number };

export function forecastStanding(input: {
  period: number;
  threshold: number;
  status: { isEliminated: boolean; eliminationPeriod: number | null; joinedPeriod: number } | null;
  birdsInPeriod: (period: number) => number;
  /** jokers from earlier periods of the season */
  jokerPeriods: JokerPeriod[];
  maxEmptyPeriods: number | null;
  poolFractions: boolean;
}): Standing {
  const { period, status, threshold } = input;
  if (status?.isEliminated) return { kind: "out", eliminationPeriod: status.eliminationPeriod };
  if (!status || status.joinedPeriod >= period) return { kind: "exempt" };

  const planWith = (extraBirds: number) => {
    const birdCount = input.birdsInPeriod(period) + extraBirds;
    return planElimination({
      birdCount,
      threshold,
      jokerPeriods: input.jokerPeriods,
      emptyStreak: emptyStreak((p) => (p === period ? birdCount : input.birdsInPeriod(p)), period, status.joinedPeriod),
      maxEmptyPeriods: input.maxEmptyPeriods,
      poolFractions: input.poolFractions,
    });
  };

  const plan = planWith(0);
  if (plan.outcome === "safe") return { kind: "safe" };
  if (plan.outcome === "covered") return { kind: "covered", shortfall: plan.shortfall };

  // fewest extra birds that turn "eliminated" into safe or covered
  let birdsToSafety = 1;
  while (birdsToSafety < plan.shortfall && planWith(birdsToSafety).outcome === "eliminated") birdsToSafety++;
  return { kind: "at-risk", shortfall: plan.shortfall, reason: plan.reason, birdsToSafety };
}
