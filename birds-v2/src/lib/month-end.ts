import "server-only";
import { db } from "@/lib/db";
import { getChallengePeriod, isPeriodOpen, kindAt, previousPeriod, type ChallengePeriod, type Kinds } from "@/lib/challenge-time";
import { planElimination } from "@/lib/rules/elimination";
import { emptyStreak } from "@/lib/rules/standing";
import { getCalendar, getPeriodRules, getSettings } from "@/lib/settings";

/** CronRun type for closing a period. Kept from the monthly era so 2026's runs still count. */
export const MONTH_END = "month-end";

export interface PeriodEndSummary {
  period: ChallengePeriod;
  safe: number;
  covered: { userId: string; jokers: number }[];
  eliminated: { userId: string; reason: string }[];
  newPlayers: number;
}

/**
 * Which period is ready to close: the last one (month or week), once its grace
 * window is over. The cron runs daily and calls this, so a changed grace
 * setting just works. Across a season boundary the previous period uses the
 * previous season's kind (December 2026 closes as a month in a weekly 2027).
 */
export async function periodDueForClose(now = new Date()): Promise<{ period: ChallengePeriod; kinds: Kinds } | null> {
  const { kindOf, graceHours, timeZone } = await getCalendar();
  const last = previousPeriod(getChallengePeriod(now, kindOf, timeZone), kindOf);
  if (isPeriodOpen(last, { kind: kindOf, now, graceHours, timeZone })) return null;
  const done = await db.cronRun.findUnique({ where: { type_year_period: { type: MONTH_END, ...last } } });
  return done ? null : { period: last, kinds: kindOf };
}

/** Close one period for every active player. Idempotent via the CronRun lock. */
export async function closePeriod(period: ChallengePeriod, kinds: Kinds): Promise<PeriodEndSummary | null> {
  const settings = await getSettings();
  const { eliminationThreshold: threshold } = await getPeriodRules(period, kindAt(kinds, period.year));

  return db.$transaction(
    async (tx) => {
      // Claim the period first: a second concurrent run fails on the unique key
      const claimed = await tx.cronRun.createMany({ data: [{ type: MONTH_END, ...period }], skipDuplicates: true });
      if (claimed.count === 0) return null;

      const [users, statuses, periodCounts, jokers] = await Promise.all([
        tx.user.findMany({ select: { id: true } }),
        tx.userChallengeStatus.findMany({ where: { year: period.year } }),
        tx.submission.groupBy({
          by: ["userId", "period"],
          where: { year: period.year, period: { lte: period.period } },
          _count: { _all: true },
        }),
        tx.userJoker.findMany({ where: { year: period.year, period: { lt: period.period } } }),
      ]);

      const statusBy = new Map(statuses.map((s) => [s.userId, s]));
      const counts = new Map(periodCounts.map((c) => [`${c.userId}:${c.period}`, c._count._all]));
      const summary: PeriodEndSummary = { period, safe: 0, covered: [], eliminated: [], newPlayers: 0 };

      for (const { id: userId } of users) {
        const status = statusBy.get(userId);
        if (status?.isEliminated) continue;
        if (!status) {
          // First period on record: they joined part-way through, so it doesn't count (v1 rule)
          await tx.userChallengeStatus.create({ data: { userId, year: period.year, joinedPeriod: period.period } });
          summary.newPlayers++;
          continue;
        }
        if (status.joinedPeriod >= period.period) continue;

        const plan = planElimination({
          birdCount: counts.get(`${userId}:${period.period}`) ?? 0,
          threshold,
          jokerPeriods: jokers
            .filter((j) => j.userId === userId)
            .map((j) => ({ year: j.year, period: j.period, available: j.totalJokers - j.usedJokers })),
          emptyStreak: emptyStreak((p) => counts.get(`${userId}:${p}`) ?? 0, period.period, status.joinedPeriod),
          maxEmptyPeriods: settings.maxEmptyPeriods,
          poolFractions: settings.poolFractionalJokers,
        });

        if (plan.outcome === "safe") {
          summary.safe++;
        } else if (plan.outcome === "covered") {
          for (const d of plan.draws) {
            await tx.jokerSpend.create({
              data: {
                userId,
                coversYear: period.year,
                coversPeriod: period.period,
                fromYear: d.fromYear,
                fromPeriod: d.fromPeriod,
                amount: d.amount,
                reason: "AUTO_ELIMINATION",
              },
            });
            await tx.userJoker.update({
              where: { userId_year_period: { userId, year: d.fromYear, period: d.fromPeriod } },
              data: { usedJokers: { increment: d.amount } },
            });
          }
          summary.covered.push({ userId, jokers: plan.shortfall });
        } else {
          await tx.userChallengeStatus.update({
            where: { id: status.id },
            data: { isEliminated: true, eliminatedAt: new Date(), eliminationPeriod: period.period },
          });
          summary.eliminated.push({ userId, reason: plan.reason });
        }
      }

      await tx.cronRun.update({
        where: { type_year_period: { type: MONTH_END, ...period } },
        data: { result: JSON.parse(JSON.stringify(summary)) },
      });
      return summary;
    },
    { timeout: 60_000 }
  );
}
