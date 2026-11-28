import type { PrismaClient } from "@/generated/prisma/client";
import type { ChallengePeriod } from "@/lib/challenge-time";
import { computeGroupJokers } from "@/lib/rules/jokers";

type Db = Pick<PrismaClient, "submission" | "userJoker">;

/**
 * Rewrite the group-joker part of one user-period (month or week) from the
 * birds counted towards that period. Groups come from Species.groupId (one
 * canonical group across regions). bonusJokers and usedJokers are never
 * touched; totalJokers is rebuilt. Takes the client so it runs inside
 * transactions and scripts alike.
 */
export async function recalculateGroupJokers(db: Db, userId: string, { year, period }: ChallengePeriod) {
  const subs = await db.submission.findMany({
    where: { userId, year, period },
    select: { bird: { select: { species: { select: { group: { select: { name: true } } } } } } },
  });
  const { total } = computeGroupJokers(subs.map((s) => s.bird?.species.group?.name ?? null));

  const existing = await db.userJoker.findUnique({ where: { userId_year_period: { userId, year, period } } });
  if (!existing && total === 0) return 0;

  await db.userJoker.upsert({
    where: { userId_year_period: { userId, year, period } },
    create: { userId, year, period, jokers: total, totalJokers: total },
    update: { jokers: total, totalJokers: total + (existing?.bonusJokers ?? 0) },
  });
  return total;
}
