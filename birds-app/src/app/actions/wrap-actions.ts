"use server";

import prisma from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { buildYearWrap, type WrapRow, type YearWrap } from "@/lib/year-wrap";

/** Once-off season wrap for the 2026 game (V1). */
const WRAP_YEAR = 2026;

export async function getYearWrap(): Promise<
  (YearWrap & { year: number; currentUserId: string | null }) | null
> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const where = { year: WRAP_YEAR };
  const [realBirds, played, jokers] = await Promise.all([
    prisma.submission.groupBy({
      by: ["userId", "month"],
      where: { ...where, isJokerSubmission: false },
      _count: { _all: true },
    }),
    prisma.submission.groupBy({ by: ["userId", "month"], where }),
    prisma.userJoker.groupBy({
      by: ["userId", "month"],
      where,
      _sum: { totalJokers: true },
    }),
  ]);

  const userIds = [...new Set(played.map((p) => p.userId))];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, username: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.username || u.name || "Anonymous"]));

  const key = (userId: string, month: number) => `${userId}|${month}`;
  const birdsBy = new Map(realBirds.map((r) => [key(r.userId, r.month), r._count._all]));
  const jokersBy = new Map(jokers.map((j) => [key(j.userId, j.month), j._sum.totalJokers ?? 0]));

  // One row per (player, month) they played in
  const rows: WrapRow[] = played.map((p) => ({
    userId: p.userId,
    name: nameOf.get(p.userId) ?? "Anonymous",
    month: p.month,
    birds: birdsBy.get(key(p.userId, p.month)) ?? 0,
    jokers: jokersBy.get(key(p.userId, p.month)) ?? 0,
    played: true,
  }));

  return { ...buildYearWrap(rows), year: WRAP_YEAR, currentUserId: session.user.id };
}
