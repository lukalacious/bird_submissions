/**
 * Period-end elimination for one player (pure — the cron fetches and writes).
 * A period is a month or a week, as the season is set up.
 *
 * A player needs `threshold` birds in the period. Each missing bird costs one
 * joker, taken from earlier periods of the season, oldest first. Not enough
 * jokers → eliminated.
 *
 * Two rules await Dale's ruling and are settings:
 * - poolFractions: v1 only spent from a month holding ≥ 1 whole joker, so
 *   0.5 + 0.5 from two months couldn't be used. Pooled = they can.
 * - maxEmptyPeriods: v1 let jokers cover a completely empty month forever
 *   (~8 inactive players survived that way). With a limit, that many empty
 *   periods in a row eliminates regardless of jokers. null = v1 behaviour.
 */

export interface JokerPeriod {
  year: number;
  period: number;
  available: number; // totalJokers − usedJokers
}

export interface JokerDraw {
  fromYear: number;
  fromPeriod: number;
  amount: number;
}

export type EliminationPlan =
  | { outcome: "safe" }
  | { outcome: "covered"; shortfall: number; draws: JokerDraw[] }
  | { outcome: "eliminated"; shortfall: number; reason: "not-enough-jokers" | "empty-periods" };

export function planElimination(input: {
  birdCount: number;
  threshold: number;
  /** earlier periods of the season, any order */
  jokerPeriods: JokerPeriod[];
  /** consecutive periods with zero birds, ending with this one */
  emptyStreak: number;
  maxEmptyPeriods: number | null;
  poolFractions: boolean;
}): EliminationPlan {
  const shortfall = Math.max(0, input.threshold - input.birdCount);
  if (shortfall === 0) return { outcome: "safe" };

  if (input.maxEmptyPeriods !== null && input.emptyStreak >= input.maxEmptyPeriods) {
    return { outcome: "eliminated", shortfall, reason: "empty-periods" };
  }

  const sources = [...input.jokerPeriods]
    .filter((p) => p.available > 0)
    .sort((a, b) => a.year - b.year || a.period - b.period);

  const draws: JokerDraw[] = [];
  let needed = shortfall;

  if (input.poolFractions) {
    for (const p of sources) {
      if (needed <= 0) break;
      const amount = Math.min(p.available, needed);
      draws.push({ fromYear: p.year, fromPeriod: p.period, amount });
      needed = round(needed - amount);
    }
  } else {
    // v1: whole jokers only, each from a period that still has ≥ 1
    const left = new Map(sources.map((p) => [`${p.year}-${p.period}`, p.available]));
    while (needed > 0) {
      const source = sources.find((p) => (left.get(`${p.year}-${p.period}`) ?? 0) >= 1);
      if (!source) break;
      const key = `${source.year}-${source.period}`;
      left.set(key, round(left.get(key)! - 1));
      const last = draws.at(-1);
      if (last && last.fromYear === source.year && last.fromPeriod === source.period) last.amount += 1;
      else draws.push({ fromYear: source.year, fromPeriod: source.period, amount: 1 });
      needed -= 1;
    }
  }

  return needed > 0
    ? { outcome: "eliminated", shortfall, reason: "not-enough-jokers" }
    : { outcome: "covered", shortfall, draws };
}

// Joker values are halves; keep float noise out of comparisons
const round = (n: number) => Math.round(n * 100) / 100;
