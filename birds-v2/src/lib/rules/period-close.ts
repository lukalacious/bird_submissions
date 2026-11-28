import { getChallengePeriod, isPeriodOpen, previousPeriod, type ChallengePeriod, type Kinds } from "@/lib/challenge-time";

/** How far back the job looks for a period it missed: more than a season of weeks. */
const LOOKBACK = 60;

/**
 * Periods ready to close at `now`, oldest first (pure — the job reads
 * `lastClosed` from CronRun): every period (month or week) whose grace window
 * is over, back to the last one that was closed. Usually that is one. It is
 * more when a long grace or a short first week lets a newer period end before
 * an older one's grace does, or when the daily cron missed a day; closing
 * oldest first keeps joker spends in order. Across a season boundary each
 * period uses its own season's kind (December 2026 closes as a month in a
 * weekly 2027).
 *
 * With no closed period on record at all (a fresh database) only the latest
 * closed period is due, so a new install never judges a season's worth of
 * history in one go.
 */
export function periodsDue(input: {
  now: Date;
  kinds: Kinds;
  graceHours: number;
  timeZone: string;
  lastClosed: ChallengePeriod | null;
}): ChallengePeriod[] {
  const { now, kinds, graceHours, timeZone, lastClosed } = input;
  const isClosed = (p: ChallengePeriod) =>
    lastClosed !== null && (p.year < lastClosed.year || (p.year === lastClosed.year && p.period <= lastClosed.period));

  const due: ChallengePeriod[] = [];
  let p = previousPeriod(getChallengePeriod(now, kinds, timeZone), kinds);
  for (let i = 0; i < LOOKBACK && !isClosed(p); i++) {
    if (!isPeriodOpen(p, { kind: kinds, now, graceHours, timeZone })) {
      due.unshift(p);
      if (lastClosed === null) break;
    }
    p = previousPeriod(p, kinds);
  }
  return due;
}
