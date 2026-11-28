import "server-only";
import { db } from "@/lib/db";
import { periodsInSeason, type ChallengePeriod, type PeriodKind } from "@/lib/challenge-time";
import { forecastStanding, type Standing } from "@/lib/rules/standing";
import { getPeriodRules, getSettings } from "@/lib/settings";

export interface PlayerStanding {
  userId: string;
  standing: Standing;
  birdCount: number;
  /** birds per period of the season (months or weeks), index 0 = period 1 */
  periods: number[];
  jokersLeft: number;
}

/**
 * Period-end forecast for one player (Today) or everyone (admin), from the
 * same three reads the period-end job makes.
 */
export async function getStandings(
  current: ChallengePeriod,
  kind: PeriodKind,
  userId?: string
): Promise<{ threshold: number; maxBirds: number; players: PlayerStanding[] }> {
  const [settings, rules] = await Promise.all([getSettings(), getPeriodRules(current, kind)]);
  const who = userId ? { userId } : {};
  const [users, statuses, counts, jokers] = await Promise.all([
    userId ? [{ id: userId }] : db.user.findMany({ select: { id: true } }),
    db.userChallengeStatus.findMany({ where: { year: current.year, ...who } }),
    db.submission.groupBy({ by: ["userId", "period"], where: { year: current.year, ...who }, _count: { _all: true } }),
    db.userJoker.findMany({ where: { year: current.year, ...who }, select: { userId: true, year: true, period: true, totalJokers: true, usedJokers: true } }),
  ]);
  const statusBy = new Map(statuses.map((s) => [s.userId, s]));
  const countBy = new Map(counts.map((c) => [`${c.userId}:${c.period}`, c._count._all]));
  const total = periodsInSeason(current.year, kind);

  const players = users.map(({ id }) => {
    const birdsInPeriod = (p: number) => countBy.get(`${id}:${p}`) ?? 0;
    // jokers earned in period N are spendable from N+1
    const earlier = jokers.filter((j) => j.userId === id && j.period < current.period);
    return {
      userId: id,
      birdCount: birdsInPeriod(current.period),
      periods: Array.from({ length: total }, (_, i) => birdsInPeriod(i + 1)),
      jokersLeft: earlier.reduce((sum, j) => sum + j.totalJokers - j.usedJokers, 0),
      standing: forecastStanding({
        period: current.period,
        threshold: rules.eliminationThreshold,
        status: statusBy.get(id) ?? null,
        birdsInPeriod,
        jokerPeriods: earlier.map((j) => ({ year: j.year, period: j.period, available: j.totalJokers - j.usedJokers })),
        maxEmptyPeriods: settings.maxEmptyPeriods,
        poolFractions: settings.poolFractionalJokers,
      }),
    };
  });
  return { threshold: rules.eliminationThreshold, maxBirds: rules.maxBirds, players };
}
