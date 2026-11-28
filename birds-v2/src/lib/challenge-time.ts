/**
 * The ONLY place that decides "which challenge month is it?".
 *
 * The game runs on South African time. Server code (Vercel = UTC) must never
 * call `new Date().getMonth()` for game logic — v1 did in 11 places and showed
 * the wrong month between 00:00 and 02:00 SAST on the 1st. Lint enforces this.
 *
 * Pure functions: `now` is injectable so every boundary is unit-testable.
 */

export const DEFAULT_TIMEZONE = "Africa/Johannesburg";

export type ChallengeMonth = { year: number; month: number };

/** Local wall-clock parts of `date` in `timeZone`. */
function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** UTC instant of local midnight on (year, month, day) in `timeZone`. */
function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  // Date.UTC normalises overflow (month 13 → January next year)
  const guess = Date.UTC(year, month - 1, day);
  const offsetAt = (ms: number) => {
    const p = zonedParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  const first = guess - offsetAt(guess);
  // Second pass corrects for a DST change between guess and result
  return new Date(guess - offsetAt(first));
}

export function getChallengeMonth(now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): ChallengeMonth {
  const { year, month } = zonedParts(now, timeZone);
  return { year, month };
}

export function previousMonth({ year, month }: ChallengeMonth): ChallengeMonth {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function nextMonth({ year, month }: ChallengeMonth): ChallengeMonth {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** 28 to 31. Day 0 of the next month is the last day of this one. */
export function daysInMonth({ year, month }: ChallengeMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Instant the month ends (local midnight starting the next month). */
export function monthEnd({ year, month }: ChallengeMonth, timeZone = DEFAULT_TIMEZONE): Date {
  return zonedMidnight(year, month + 1, 1, timeZone);
}

/**
 * Can submissions for `target` still be added or edited? True for the current
 * month, and for the previous month until `graceHours` after it ended.
 */
export function isMonthOpen(
  target: ChallengeMonth,
  opts: { now?: Date; graceHours?: number; timeZone?: string } = {}
): boolean {
  const { now = new Date(), graceHours = 0, timeZone = DEFAULT_TIMEZONE } = opts;
  const start = zonedMidnight(target.year, target.month, 1, timeZone);
  const closes = monthEnd(target, timeZone).getTime() + graceHours * 3_600_000;
  return now.getTime() >= start.getTime() && now.getTime() < closes;
}

/** Check-in for month N closes at the end of `deadlineDay` of month N+1. */
export function checkInDeadline(
  target: ChallengeMonth,
  deadlineDay: number,
  timeZone = DEFAULT_TIMEZONE
): Date {
  const { year, month } = nextMonth(target);
  return zonedMidnight(year, month, deadlineDay + 1, timeZone);
}

/** Check-in for `target` opens on `opensDay` of that month and runs to the deadline. */
export function isCheckInOpen(
  target: ChallengeMonth,
  opts: { now?: Date; opensDay?: number; deadlineDay: number; timeZone?: string }
): boolean {
  const { now = new Date(), opensDay = 20, deadlineDay, timeZone = DEFAULT_TIMEZONE } = opts;
  const opens = zonedMidnight(target.year, target.month, opensDay, timeZone);
  const closes = checkInDeadline(target, deadlineDay, timeZone);
  return now.getTime() >= opens.getTime() && now.getTime() < closes.getTime();
}

/** Whole days/hours/minutes until `end` (zeros once passed) — for countdowns. */
export function timeUntil(end: Date, now: Date = new Date()) {
  const ms = Math.max(0, end.getTime() - now.getTime());
  return {
    ms,
    days: Math.floor(ms / 86_400_000),
    hours: Math.floor((ms % 86_400_000) / 3_600_000),
    minutes: Math.floor((ms % 3_600_000) / 60_000),
  };
}

/**
 * Months a player can add to right now: the current month, plus last month
 * while its grace window runs. Newest first.
 */
export function openMonths(
  opts: { now?: Date; graceHours?: number; timeZone?: string } = {}
): ChallengeMonth[] {
  const { now = new Date(), timeZone = DEFAULT_TIMEZONE } = opts;
  const current = getChallengeMonth(now, timeZone);
  const previous = previousMonth(current);
  return isMonthOpen(previous, opts) ? [current, previous] : [current];
}

/**
 * The month whose check-in is open right now, if any: this month from
 * `opensDay`, or last month until its deadline. The windows never overlap.
 */
export function openCheckInMonth(opts: {
  now?: Date;
  opensDay?: number;
  deadlineDay: number;
  timeZone?: string;
}): ChallengeMonth | null {
  const { now = new Date(), timeZone = DEFAULT_TIMEZONE } = opts;
  const current = getChallengeMonth(now, timeZone);
  if (isCheckInOpen(current, opts)) return current;
  const previous = previousMonth(current);
  return isCheckInOpen(previous, opts) ? previous : null;
}

// ---------------------------------------------------------------------------
// Challenge periods: the unit a target, the elimination check and group
// jokers run on. A season is MONTHLY (period = month, 1–12) or WEEKLY.
//
// Weekly seasons run Monday 00:00 to Sunday 23:59 local time. Week 1 is the
// week holding 1 January, cut short at 1 January; the last week is cut short
// at 31 December. A partial week's target is pro-rated (see period-rules).
// So in 2027 (1 Jan is a Friday) week 1 is Fri 1–Sun 3 Jan, week 2 is
// Mon 4–Sun 10 Jan, and week 53 is Mon 27–Fri 31 Dec.
// ---------------------------------------------------------------------------

export type PeriodKind = "MONTHLY" | "WEEKLY";

/**
 * A season's period kind, or a lookup by season year. Seasons can differ
 * (2026 monthly, 2027 weekly), and the grace window of one season's last
 * period runs into the next season, so code that crosses a season boundary
 * passes the lookup.
 */
export type Kinds = PeriodKind | ((year: number) => PeriodKind);
export const kindAt = (kinds: Kinds, year: number): PeriodKind => (typeof kinds === "function" ? kinds(year) : kinds);

/** One period of one season. In a MONTHLY season `period` is the month. */
export type ChallengePeriod = { year: number; period: number };

/** A calendar day, no time zone attached. */
export type CalendarDay = { year: number; month: number; day: number };

const DAY_MS = 86_400_000;
const utcDay = ({ year, month, day }: CalendarDay) => Date.UTC(year, month - 1, day);

function dayFromUtc(ms: number): CalendarDay {
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysInYear = (year: number) => (isLeap(year) ? 366 : 365);

/** 0-based day of the year. */
const dayOfYear = (d: CalendarDay) => Math.round((utcDay(d) - Date.UTC(d.year, 0, 1)) / DAY_MS);

/** Days 1 January sits after the Monday of its week (Mon = 0 … Sun = 6). */
const jan1Offset = (year: number) => (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;

/** Number of periods in a season: 12 months, or 53–54 weeks. */
export function periodsInSeason(year: number, kinds: Kinds): number {
  if (kindAt(kinds, year) === "MONTHLY") return 12;
  return Math.floor((daysInYear(year) - 1 + jan1Offset(year)) / 7) + 1;
}

/** The period a calendar day falls in. */
export function periodOfDay(d: CalendarDay, kinds: Kinds): ChallengePeriod {
  if (kindAt(kinds, d.year) === "MONTHLY") return { year: d.year, period: d.month };
  return { year: d.year, period: Math.floor((dayOfYear(d) + jan1Offset(d.year)) / 7) + 1 };
}

/** First and last calendar day of a period (inclusive). */
export function periodDays({ year, period }: ChallengePeriod, kinds: Kinds): { first: CalendarDay; last: CalendarDay } {
  if (kindAt(kinds, year) === "MONTHLY") {
    return { first: { year, month: period, day: 1 }, last: { year, month: period, day: daysInMonth({ year, month: period }) } };
  }
  const offset = jan1Offset(year);
  const start = Math.max(0, (period - 1) * 7 - offset);
  const end = Math.min(daysInYear(year) - 1, period * 7 - offset - 1);
  const jan1 = Date.UTC(year, 0, 1);
  return { first: dayFromUtc(jan1 + start * DAY_MS), last: dayFromUtc(jan1 + end * DAY_MS) };
}

/** Length of a period in days: 28–31 for a month, 1–7 for a week. */
export function periodLength(p: ChallengePeriod, kinds: Kinds): number {
  const { first, last } = periodDays(p, kinds);
  return Math.round((utcDay(last) - utcDay(first)) / DAY_MS) + 1;
}

export function getChallengePeriod(now: Date, kinds: Kinds, timeZone = DEFAULT_TIMEZONE): ChallengePeriod {
  const { year, month, day } = zonedParts(now, timeZone);
  return periodOfDay({ year, month, day }, kinds);
}

export function previousPeriod({ year, period }: ChallengePeriod, kinds: Kinds): ChallengePeriod {
  return period > 1 ? { year, period: period - 1 } : { year: year - 1, period: periodsInSeason(year - 1, kinds) };
}

export function nextPeriod({ year, period }: ChallengePeriod, kinds: Kinds): ChallengePeriod {
  return period < periodsInSeason(year, kinds) ? { year, period: period + 1 } : { year: year + 1, period: 1 };
}

/** Instant the period starts (local midnight on its first day). */
export function periodStart(p: ChallengePeriod, kinds: Kinds, timeZone = DEFAULT_TIMEZONE): Date {
  const { first } = periodDays(p, kinds);
  return zonedMidnight(first.year, first.month, first.day, timeZone);
}

/** Instant the period ends (local midnight after its last day). */
export function periodEnd(p: ChallengePeriod, kinds: Kinds, timeZone = DEFAULT_TIMEZONE): Date {
  const { last } = periodDays(p, kinds);
  return zonedMidnight(last.year, last.month, last.day + 1, timeZone);
}

type PeriodOpts = { kind: Kinds; now?: Date; graceHours?: number; timeZone?: string };

/** Can birds still be added to `target`? The current period, and the last one during its grace window. */
export function isPeriodOpen(target: ChallengePeriod, opts: PeriodOpts): boolean {
  const { kind, now = new Date(), graceHours = 0, timeZone = DEFAULT_TIMEZONE } = opts;
  const closes = periodEnd(target, kind, timeZone).getTime() + graceHours * 3_600_000;
  return now.getTime() >= periodStart(target, kind, timeZone).getTime() && now.getTime() < closes;
}

/**
 * Periods a player can add to right now, newest first: the current one, and
 * each earlier one whose grace window is still running. Usually that is one
 * or two, but a short first week (or a long grace) can leave three open:
 * with 96 hours' grace, December 2026 is still open on Monday 4 January 2027,
 * in week 2.
 */
export function openPeriods(opts: PeriodOpts): ChallengePeriod[] {
  const { kind, now = new Date(), timeZone = DEFAULT_TIMEZONE } = opts;
  const open = [getChallengePeriod(now, kind, timeZone)];
  // grace is capped at a week in settings, so a handful of steps back is enough
  for (let i = 0; i < 8; i++) {
    const earlier = previousPeriod(open.at(-1)!, kind);
    if (!isPeriodOpen(earlier, opts)) break;
    open.push(earlier);
  }
  return open;
}

/**
 * The calendar month a bird logged now for period `p` belongs to: today's
 * month, or the period's last day when it is logged during the grace window.
 * Keeps the monthly views (Sightings, golden birds, check-ins) right in a
 * weekly season.
 */
export function calendarMonthFor(p: ChallengePeriod, kind: Kinds, now: Date, timeZone = DEFAULT_TIMEZONE): ChallengeMonth {
  if (now.getTime() >= periodEnd(p, kind, timeZone).getTime()) {
    const { last } = periodDays(p, kind);
    return { year: last.year, month: last.month };
  }
  return getChallengeMonth(now, timeZone);
}

/**
 * The period a calendar month's bonus jokers (check-in, golden photos) are
 * credited to: the period holding the month's last day. Spendable from the
 * period after, like every joker.
 */
export function bonusPeriodFor({ year, month }: ChallengeMonth, kind: Kinds): ChallengePeriod {
  return periodOfDay({ year, month, day: daysInMonth({ year, month }) }, kind);
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const shortMonth = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);

/** "March", or "Week 2 · 4–10 Jan" / "Week 5 · 25 Jan–31 Jan" style labels. */
export function periodLabel(p: ChallengePeriod, kinds: Kinds): string {
  const kind = kindAt(kinds, p.year);
  if (kind === "MONTHLY") return MONTH_NAMES[p.period - 1];
  const { first, last } = periodDays(p, kind);
  const range =
    first.month === last.month
      ? first.day === last.day
        ? `${first.day} ${shortMonth(first.month)}`
        : `${first.day}–${last.day} ${shortMonth(first.month)}`
      : `${first.day} ${shortMonth(first.month)}–${last.day} ${shortMonth(last.month)}`;
  return `Week ${p.period} · ${range}`;
}

/** "month" or "week", for copy such as "3 birds left this week". */
export const periodNoun = (kind: PeriodKind) => (kind === "MONTHLY" ? "month" : "week");

/** Compact label for lists: "Mar", or "Wk 3". */
export function periodShortLabel(p: ChallengePeriod, kinds: Kinds): string {
  return kindAt(kinds, p.year) === "MONTHLY" ? shortMonth(p.period) : `Wk ${p.period}`;
}

/** Has `year`'s season begun (local midnight on 1 January)? */
export function seasonStarted(year: number, now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): boolean {
  return now.getTime() >= zonedMidnight(year, 1, 1, timeZone).getTime();
}

/**
 * When a season's monthly/weekly choice locks: the end of its first week
 * (midnight after the first Sunday; 2027: Monday 4 Jan 00:00 SAST). Until
 * then admins can still switch. Nothing has to move when they do: every
 * bird logged by then counts as period 1 either way (week 1 and January both
 * start on 1 January), and no period can close before week 1 ends.
 */
export function seasonKindLocksAt(year: number, timeZone = DEFAULT_TIMEZONE): Date {
  return periodEnd({ year, period: 1 }, "WEEKLY", timeZone);
}

export function isSeasonKindLocked(year: number, now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): boolean {
  return now.getTime() >= seasonKindLocksAt(year, timeZone).getTime();
}
