import "server-only";
import { db } from "@/lib/db";
import type { ReactionRow } from "@/lib/reactions";

/** Live reactions on these birds. Per viewer and always fresh, so never cached. */
export async function getReactionRows(submissionIds: string[]): Promise<ReactionRow[]> {
  if (submissionIds.length === 0) return [];
  const rows = await db.reaction.findMany({
    where: { submissionId: { in: submissionIds }, active: true },
    orderBy: { createdAt: "asc" },
    select: { submissionId: true, userId: true, kind: true, user: { select: { name: true, username: true } } },
  });
  return rows.map((r) => ({
    submissionId: r.submissionId,
    userId: r.userId,
    kind: r.kind,
    userName: r.user.username ?? r.user.name ?? "Player",
  }));
}
