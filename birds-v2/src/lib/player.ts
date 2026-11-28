import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import type { ChallengePeriod } from "@/lib/challenge-time";

/**
 * One player's numbers for a period (month or week), in two queries — v1's
 * dashboard needed ~60 (getJokerHistory called getUserJokerInfo 12 times).
 * Callers resolve the user via lib/dal.ts first; never pass a client-supplied id.
 */
export const getPeriodSnapshot = cache(async (userId: string, { year, period }: ChallengePeriod) => {
  const [birdCount, jokerPeriods] = await Promise.all([
    db.submission.count({ where: { userId, year, period } }),
    db.userJoker.findMany({
      where: { userId, year },
      select: { period: true, totalJokers: true, usedJokers: true },
    }),
  ]);

  // Jokers earned in period N are spendable from N+1 — never the same period
  const spendable = jokerPeriods
    .filter((j) => j.period < period)
    .reduce((sum, j) => sum + j.totalJokers - j.usedJokers, 0);
  const earningThisPeriod = jokerPeriods.find((j) => j.period === period)?.totalJokers ?? 0;

  return { birdCount, spendable, earningThisPeriod };
});
