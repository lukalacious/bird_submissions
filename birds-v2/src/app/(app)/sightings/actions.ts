"use server";

import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePlayer } from "@/lib/dal";
import { sendPush } from "@/lib/push";
import { REACTION_KINDS, reactionPush } from "@/lib/reactions";

const ReactInput = z.object({
  // the outing's birds, newest first, as the feed listed them
  submissionIds: z.array(z.string().min(1)).min(1).max(60),
  kind: z.enum(REACTION_KINDS),
  on: z.boolean(),
});

export type ReactResult = { ok: true } | { ok: false; error: string };

/**
 * React to a clubmate's outing, or take the reaction back. The client says
 * which state it wants (`on`), so a double tap or a retry can't flip it twice.
 */
export async function setReaction(input: z.input<typeof ReactInput>): Promise<ReactResult> {
  const me = await requirePlayer();
  const parsed = ReactInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That didn't work. Refresh and try again." };
  const { submissionIds, kind, on } = parsed.data;

  const birds = await db.submission.findMany({
    where: { id: { in: submissionIds } },
    select: { id: true, userId: true, customName: true, bird: { select: { displayName: true } } },
  });
  const owner = birds[0]?.userId;
  // an outing is one player's birds; anything else isn't a list the feed sent
  if (!owner || birds.some((b) => b.userId !== owner)) return { ok: false, error: "That sighting has been removed." };
  if (owner === me.id) return { ok: false, error: "That one's yours." };
  const ids = birds.map((b) => b.id);

  if (!on) {
    await db.reaction.updateMany({ where: { userId: me.id, kind, submissionId: { in: ids } }, data: { active: false } });
    return { ok: true };
  }

  const existing = await db.reaction.findMany({ where: { userId: me.id, kind, submissionId: { in: ids } }, select: { id: true } });
  if (existing.length > 0) {
    // reacted before (maybe taken back since): switch it on again, quietly
    await db.reaction.updateMany({ where: { id: { in: existing.map((e) => e.id) } }, data: { active: true } });
    return { ok: true };
  }
  // hang it on the first bird the feed listed that still exists
  const anchor = submissionIds.find((id) => ids.includes(id))!;
  try {
    await db.reaction.create({ data: { submissionId: anchor, userId: me.id, kind } });
  } catch (e) {
    // a second tap raced the first: the reaction is there, which is what was asked for
    if ((e as { code?: string }).code === "P2002") return { ok: true };
    throw e;
  }

  // first reaction of this kind from this player on this outing: tell the owner, once
  const reactor = me.username ?? me.name ?? "A clubmate";
  const names = birds.map((b) => b.bird?.displayName ?? b.customName ?? "bird");
  after(() => sendPush([owner], reactionPush(reactor, kind, names)).catch(() => {}));
  return { ok: true };
}
