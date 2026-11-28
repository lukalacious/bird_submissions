/**
 * The one-line nudge at the top of Sightings: where the player stands this
 * month and who is just ahead. Pure, so the wording is unit-tested.
 */

export interface RivalRow {
  userId: string;
  name: string;
  monthBirds: number;
  isEliminated: boolean;
}

const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};
const birds = (n: number) => `${n} ${n === 1 ? "bird" : "birds"}`;

/** null when there's nothing useful to say (not playing, or nobody has twitched). */
export function rivalryLine(rows: RivalRow[], meId: string, monthName: string): string | null {
  const playing = rows.filter((r) => !r.isEliminated);
  const me = playing.find((r) => r.userId === meId);
  const active = playing.filter((r) => r.monthBirds > 0).sort((a, b) => b.monthBirds - a.monthBirds);
  if (!me) return null;
  if (me.monthBirds === 0) {
    if (active.length === 0) return `Nobody has twitched in ${monthName} yet. Be first.`;
    return `${active.length === 1 ? "1 clubmate has" : `${active.length} clubmates have`} twitched in ${monthName}. You haven't yet.`;
  }

  const ahead = active.filter((r) => r.monthBirds > me.monthBirds);
  const level = active.filter((r) => r.monthBirds === me.monthBirds && r.userId !== meId);
  if (ahead.length === 0) {
    if (level.length > 0) return `You share the lead in ${monthName} with ${level[0].name}${level.length > 1 ? ` and ${level.length - 1} more` : ""}.`;
    const second = active.find((r) => r.userId !== meId);
    return second ? `You lead ${monthName} by ${birds(me.monthBirds - second.monthBirds)}, ahead of ${second.name}.` : `You lead ${monthName}.`;
  }
  const next = ahead.at(-1)!;
  return `You're ${ordinal(ahead.length + 1)} in ${monthName}, ${birds(next.monthBirds - me.monthBirds)} behind ${next.name}.`;
}
