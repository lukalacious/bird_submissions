import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { bonusPeriodFor, type ChallengeMonth, type Kinds } from "@/lib/challenge-time";
import { calculateMonthBonus, carriedLegacyLines } from "@/lib/rules/check-in-bonus";

type Db = Pick<PrismaClient, "monthlyCheckIn" | "photo" | "specialBird" | "userJoker" | "jokerAdjustment">;

/**
 * The ONLY writer of bonusJokers for one user-month: check-in answers plus
 * golden birds proven by a photo (pending or approved; an admin reject
 * removes it), plus any manual admin adjustments. v1 had two writers that disagreed. Group jokers (jokers) and
 * usedJokers are left alone; totalJokers is rebuilt.
 *
 * Bonus jokers stay monthly in every season. They are written to the period
 * holding the month's last day: the month itself in a monthly season, the
 * week of the month's last day in a weekly one (see bonusPeriodFor).
 */
export async function recalculateBonusJokers(db: Db, userId: string, { year, month }: ChallengeMonth, kinds: Kinds) {
  const { period } = bonusPeriodFor({ year, month }, kinds);
  const [checkIn, golden, photos, adjustments] = await Promise.all([
    db.monthlyCheckIn.findUnique({ where: { userId_year_month: { userId, year, month } } }),
    db.specialBird.findMany({ where: { year, month, kind: "GOLDEN" }, select: { speciesId: true } }),
    db.photo.findMany({
      where: { userId, year, month, status: { not: "REJECTED" } },
      select: { submission: { select: { speciesId: true } } },
    }),
    db.jokerAdjustment.findMany({ where: { userId, year, month }, orderBy: { createdAt: "asc" }, select: { reason: true, amount: true } }),
  ]);
  const goldenSpecies = new Set(golden.map((g) => g.speciesId));
  const proven = new Set(
    photos.map((p) => p.submission.speciesId).filter((s): s is string => !!s && goldenSpecies.has(s))
  );

  const existing = await db.userJoker.findUnique({ where: { userId_year_period: { userId, year, period } } });
  const { total, breakdown } = calculateMonthBonus({
    year,
    checkIn,
    goldenWithPhoto: proven.size,
    carried: carriedLegacyLines(existing?.bonusBreakdown),
    adjustments,
  });
  const bonusBreakdown = breakdown as unknown as Prisma.InputJsonValue;

  if (!existing && total === 0 && adjustments.length === 0) return 0;
  await db.userJoker.upsert({
    where: { userId_year_period: { userId, year, period } },
    create: { userId, year, period, bonusJokers: total, bonusBreakdown, totalJokers: total },
    update: { bonusJokers: total, bonusBreakdown, totalJokers: (existing?.jokers ?? 0) + total },
  });
  return total;
}
