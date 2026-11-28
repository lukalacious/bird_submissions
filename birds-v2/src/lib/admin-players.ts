import "server-only";
import { db } from "@/lib/db";
import type { ChallengeMonth, ChallengePeriod } from "@/lib/challenge-time";
import { recalculateBonusJokers } from "@/lib/bonus-db";
import { getSeasonKinds } from "@/lib/settings";

/**
 * Hand-edits an admin can make to a player. Each returns an error message,
 * or null when it worked. The server actions add auth, logging and cache tags.
 */

export async function addJokerAdjustment(input: { userId: string; month: ChallengeMonth; amount: number; reason: string; adminId: string }) {
  const { userId, month, amount, reason, adminId } = input;
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 20 || (amount * 2) % 1 !== 0) {
    return "Enter a whole or half number of jokers between −20 and 20, not zero.";
  }
  if (reason.trim().length < 3) return "Say why, in a few words. The player sees it on their joker list.";
  const kinds = await getSeasonKinds();
  await db.$transaction(async (tx) => {
    await tx.jokerAdjustment.create({ data: { userId, ...month, amount, reason: reason.trim(), adminId } });
    await recalculateBonusJokers(tx, userId, month, kinds);
  });
  return null;
}

export async function removeJokerAdjustment(id: string) {
  const adj = await db.jokerAdjustment.findUnique({ where: { id } });
  if (!adj) return { error: "That adjustment was already removed.", adjustment: null };
  const kinds = await getSeasonKinds();
  await db.$transaction(async (tx) => {
    await tx.jokerAdjustment.delete({ where: { id } });
    await recalculateBonusJokers(tx, adj.userId, { year: adj.year, month: adj.month }, kinds);
  });
  return { error: null, adjustment: adj };
}

/** Put a player out of the season by hand (the period-end job does this automatically). */
export async function eliminatePlayer(userId: string, { year, period }: ChallengePeriod) {
  await db.userChallengeStatus.upsert({
    where: { userId_year: { userId, year } },
    // no record yet means this is their first period, as period-end would record it
    create: { userId, year, joinedPeriod: period, isEliminated: true, eliminatedAt: new Date(), eliminationPeriod: period },
    update: { isEliminated: true, eliminatedAt: new Date(), eliminationPeriod: period },
  });
}

/** Back in. Period-end judges them again from the next close, like anyone else. */
export async function reinstatePlayer(userId: string, year: number) {
  const status = await db.userChallengeStatus.findUnique({ where: { userId_year: { userId, year } } });
  if (!status?.isEliminated) return "That player isn't out.";
  await db.userChallengeStatus.update({ where: { id: status.id }, data: { isEliminated: false, eliminatedAt: null, eliminationPeriod: null } });
  return null;
}

export async function setRole(userId: string, role: "USER" | "ADMIN", adminId: string) {
  if (userId === adminId) return "You can't change your own role. Ask another admin.";
  await db.user.update({ where: { id: userId }, data: { role } });
  return null;
}

/** Deletes the player and everything they logged. The typed email is the confirmation. */
export async function removePlayer(userId: string, typedEmail: string, adminId: string) {
  if (userId === adminId) return "You can't remove yourself.";
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return "That player no longer exists.";
  if (typedEmail.trim().toLowerCase() !== user.email.toLowerCase()) return "The email you typed doesn't match this player. Nothing was removed.";
  await db.user.delete({ where: { id: userId } });
  return null;
}
