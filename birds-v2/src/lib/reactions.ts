/**
 * Reactions on outings in Sightings → Latest. Pure: the kinds, and how rows
 * on single birds add up to one outing's reaction bar.
 */

export const REACTION_KINDS = ["NICE", "CRACKER", "GRIPPED"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

/** Birders' words: a "cracker" is a cracking bird; "gripped off" is how you feel when someone else saw it. */
export const REACTIONS: Record<ReactionKind, { emoji: string; label: string; short: string; verb: string }> = {
  NICE: { emoji: "👏", label: "Nice one", short: "Nice one", verb: "says nice one" },
  CRACKER: { emoji: "🔥", label: "Cracker", short: "Cracker", verb: "calls it a cracker" },
  GRIPPED: { emoji: "😭", label: "Gripped off", short: "Gripped", verb: "is gripped off" },
};

export interface ReactionRow {
  submissionId: string;
  userId: string;
  userName: string;
  kind: ReactionKind;
}

export interface OutingReactions {
  /** per kind: how many players, and whether the viewer is one of them */
  counts: Record<ReactionKind, { count: number; mine: boolean }>;
  /** everyone who reacted, the viewer first as "You" */
  names: string[];
}

export const noReactions = (): OutingReactions => ({
  counts: { NICE: { count: 0, mine: false }, CRACKER: { count: 0, mine: false }, GRIPPED: { count: 0, mine: false } },
  names: [],
});

/**
 * An outing's bar from the rows on any of its birds. A player counts once
 * per kind even if (after the outing grew) they reacted to two of its birds.
 */
export function summariseReactions(rows: ReactionRow[], birdIds: readonly string[], viewerId: string): OutingReactions {
  const inOuting = new Set(birdIds);
  const out = noReactions();
  const seen = new Set<string>();
  const people = new Map<string, string>();
  for (const r of rows) {
    if (!inOuting.has(r.submissionId) || seen.has(`${r.userId}|${r.kind}`)) continue;
    seen.add(`${r.userId}|${r.kind}`);
    out.counts[r.kind].count += 1;
    if (r.userId === viewerId) out.counts[r.kind].mine = true;
    people.set(r.userId, r.userId === viewerId ? "You" : r.userName);
  }
  out.names = [...people.entries()].sort((a, b) => Number(b[0] === viewerId) - Number(a[0] === viewerId)).map(([, name]) => name);
  return out;
}

/** "You, Dale and 2 others" */
export function reactorNames(names: string[], show = 2): string {
  if (names.length === 0) return "";
  if (names.length <= show + 1) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, show).join(", ")} and ${names.length - show} others`;
}

/** The push a player gets when a clubmate reacts to their outing. */
export function reactionPush(reactor: string, kind: ReactionKind, birds: string[]) {
  const what = birds.length === 1 ? `your ${birds[0]}` : `your ${birds.length} birds`;
  return { title: `${REACTIONS[kind].emoji} ${reactor} ${REACTIONS[kind].verb}`, body: `On ${what}.`, url: "/sightings" };
}
