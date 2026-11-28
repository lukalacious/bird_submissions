import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/lib/db";
import {
  DEFAULT_TIMEZONE,
  periodLength,
  type ChallengeMonth,
  type ChallengePeriod,
  type PeriodKind,
} from "@/lib/challenge-time";
import { resolveMonthRules, resolvePeriodRules } from "@/lib/rules/month-rules";

export const SETTINGS_TAG = "settings";

const DEFAULTS = {
  maxBirdsPerPeriod: 31,
  eliminationThreshold: 30,
  timezone: DEFAULT_TIMEZONE,
  graceHours: 48,
  checkInDeadlineDay: 7,
  poolFractionalJokers: true,
  maxEmptyPeriods: 2 as number | null,
};

/** Game settings — read on nearly every page, so cached until an admin edits them. */
export async function getSettings() {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("days");

  const row = await db.settings.findUnique({ where: { id: "default" } });
  return { ...DEFAULTS, ...row };
}

export interface SeasonSetup {
  year: number;
  periodKind: PeriodKind;
  /** birds per month, or per full week */
  maxBirdsPerPeriod: number;
  eliminationThreshold: number;
  /** true when an admin saved this season; false = defaults */
  saved: boolean;
}

async function seasonRows() {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("days");

  return db.season.findMany();
}

/**
 * How one season is played: its period kind and its targets. A season with
 * no Season row is MONTHLY on the Settings defaults (2026 and earlier).
 */
export async function getSeason(year: number): Promise<SeasonSetup> {
  const [settings, rows] = await Promise.all([getSettings(), seasonRows()]);
  const row = rows.find((r) => r.year === year);
  return {
    year,
    periodKind: row?.periodKind ?? "MONTHLY",
    maxBirdsPerPeriod: row?.maxBirdsPerPeriod ?? settings.maxBirdsPerPeriod,
    eliminationThreshold: row?.eliminationThreshold ?? settings.eliminationThreshold,
    saved: Boolean(row),
  };
}

/** Period kind of every season, as a lookup by year (missing = MONTHLY). */
export async function getSeasonKinds(): Promise<(year: number) => PeriodKind> {
  const rows = await seasonRows();
  const byYear = new Map(rows.map((r) => [r.year, r.periodKind]));
  return (year: number) => byYear.get(year) ?? "MONTHLY";
}

/** Everything that decides which period it is and what is open. */
export async function getCalendar() {
  const [settings, kindOf] = await Promise.all([getSettings(), getSeasonKinds()]);
  return { kindOf, graceHours: settings.graceHours, timeZone: settings.timezone, settings };
}

/** Bird cap and elimination threshold for one month (monthly override → season → global). */
export async function getMonthRules({ year, month }: ChallengeMonth) {
  const [season, monthly] = await Promise.all([getSeason(year), monthOverride(year, month)]);
  return resolveMonthRules(season, monthly);
}

async function monthOverride(year: number, month: number) {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("days");

  return db.monthlySettings.findUnique({ where: { year_month: { year, month } } });
}

/**
 * Bird cap and elimination threshold for one period. Monthly seasons keep
 * per-month overrides; weekly ones pro-rate the season's values for the
 * partial first and last weeks.
 */
export async function getPeriodRules(p: ChallengePeriod, kind: PeriodKind) {
  if (kind === "MONTHLY") return getMonthRules({ year: p.year, month: p.period });
  const season = await getSeason(p.year);
  return resolvePeriodRules({ kind, season, days: periodLength(p, kind) });
}
