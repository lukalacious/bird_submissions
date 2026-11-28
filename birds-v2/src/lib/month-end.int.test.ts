/**
 * closePeriod against v2-staging (npm run test:int), in far-future seasons
 * with a threshold of 3 so the fixtures stay small: June 2099 of a monthly
 * season, and week 10 of a weekly 2097.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn() }));

const { db } = await import("./db");
const { closePeriod } = await import("./month-end");

const YEAR = 2099;
const JUNE = { year: YEAR, period: 6 };
const WEEK_YEAR = 2097;
const WEEK_10 = { year: WEEK_YEAR, period: 10 };
const tag = `monthend-test-${Date.now()}`;
const ids: Record<"safe" | "covered" | "empty" | "fresh", string> = { safe: "", covered: "", empty: "", fresh: "" };
const weekly: Record<"safe" | "covered" | "short", string> = { safe: "", covered: "", short: "" };

let birds: { id: string; speciesId: string; regionId: string }[] = [];
const sub = (userId: string, i: number, year: number, period: number) => ({
  userId, birdId: birds[i].id, speciesId: birds[i].speciesId, regionId: birds[i].regionId, year, month: 1, period,
});
const newUser = async (key: string) => {
  const email = `${tag}-${key}@example.test`;
  return (await db.user.create({ data: { email, emailNormalized: email, identityCheckedAt: new Date() } })).id;
};

beforeAll(async () => {
  birds = await db.bird.findMany({ distinct: ["speciesId"], take: 4, select: { id: true, speciesId: true, regionId: true } });

  // --- monthly 2099 (no Season row: monthly by default) ---
  await db.monthlySettings.create({ data: { year: YEAR, month: 6, maxBirdsPerPeriod: 31, eliminationThreshold: 3 } });
  for (const key of Object.keys(ids) as (keyof typeof ids)[]) ids[key] = await newUser(key);
  for (const key of ["safe", "covered", "empty"] as const) {
    await db.userChallengeStatus.create({ data: { userId: ids[key], year: YEAR, joinedPeriod: 1 } });
  }
  await db.submission.createMany({
    data: [sub(ids.safe, 0, YEAR, 6), sub(ids.safe, 1, YEAR, 6), sub(ids.safe, 2, YEAR, 6), sub(ids.covered, 3, YEAR, 6), sub(ids.empty, 0, YEAR, 3)],
  });
  // covered: short by 2, holding 1.5 (Jan) + 0.5 (Feb) — only works with pooling
  await db.userJoker.createMany({
    data: [
      { userId: ids.covered, year: YEAR, period: 1, totalJokers: 1.5 },
      { userId: ids.covered, year: YEAR, period: 2, totalJokers: 0.5 },
      { userId: ids.empty, year: YEAR, period: 1, totalJokers: 50 },
    ],
  });

  // --- weekly 2097: 3 birds a week ---
  await db.season.create({ data: { year: WEEK_YEAR, periodKind: "WEEKLY", maxBirdsPerPeriod: 3, eliminationThreshold: 3 } });
  for (const key of Object.keys(weekly) as (keyof typeof weekly)[]) {
    weekly[key] = await newUser(`week-${key}`);
    await db.userChallengeStatus.create({ data: { userId: weekly[key], year: WEEK_YEAR, joinedPeriod: 1 } });
  }
  await db.submission.createMany({
    data: [
      sub(weekly.safe, 0, WEEK_YEAR, 10), sub(weekly.safe, 1, WEEK_YEAR, 10), sub(weekly.safe, 2, WEEK_YEAR, 10),
      sub(weekly.covered, 0, WEEK_YEAR, 10),
      sub(weekly.short, 0, WEEK_YEAR, 10),
      // birds in week 9 keep the empty-week rule out of it
      sub(weekly.covered, 1, WEEK_YEAR, 9), sub(weekly.short, 1, WEEK_YEAR, 9),
    ],
  });
  await db.userJoker.createMany({
    data: [
      // covered: 2 short in week 10, 2 jokers from week 4
      { userId: weekly.covered, year: WEEK_YEAR, period: 4, totalJokers: 2 },
      // short: a joker earned in week 10 itself can't be spent on week 10
      { userId: weekly.short, year: WEEK_YEAR, period: 10, totalJokers: 5 },
    ],
  });
});

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { startsWith: tag } } });
  for (const year of [YEAR, WEEK_YEAR]) {
    await db.userChallengeStatus.deleteMany({ where: { year } });
    await db.cronRun.deleteMany({ where: { year } });
    await db.monthlySettings.deleteMany({ where: { year } });
  }
  await db.season.deleteMany({ where: { year: WEEK_YEAR } });
});

describe("closePeriod, monthly season", () => {
  it("covers, eliminates and registers newcomers in one pass", async () => {
    const summary = await closePeriod(JUNE, "MONTHLY");
    expect(summary).not.toBeNull();

    expect(summary!.covered).toContainEqual({ userId: ids.covered, jokers: 2 });
    const spends = await db.jokerSpend.findMany({ where: { userId: ids.covered }, orderBy: { fromPeriod: "asc" } });
    expect(spends.map((s) => [s.fromPeriod, s.amount])).toEqual([
      [1, 1.5],
      [2, 0.5],
    ]);
    const used = await db.userJoker.findMany({ where: { userId: ids.covered }, orderBy: { period: "asc" } });
    expect(used.map((u) => u.usedJokers)).toEqual([1.5, 0.5]);

    // three empty months in a row (4, 5, 6) beats 50 jokers when the limit is 2
    expect(summary!.eliminated).toContainEqual({ userId: ids.empty, reason: "empty-periods" });
    const status = await db.userChallengeStatus.findUniqueOrThrow({ where: { userId_year: { userId: ids.empty, year: YEAR } } });
    expect(status).toMatchObject({ isEliminated: true, eliminationPeriod: 6 });

    expect(summary!.eliminated.map((e) => e.userId)).not.toContain(ids.safe);
    const fresh = await db.userChallengeStatus.findUniqueOrThrow({ where: { userId_year: { userId: ids.fresh, year: YEAR } } });
    expect(fresh.joinedPeriod).toBe(6);
  }, 60_000);

  it("never closes the same month twice", async () => {
    expect(await closePeriod(JUNE, "MONTHLY")).toBeNull();
    expect(await db.jokerSpend.count({ where: { userId: ids.covered } })).toBe(2);
  }, 60_000);
});

describe("closePeriod, weekly season", () => {
  it("judges one week against the weekly target, spending jokers from earlier weeks only", async () => {
    const summary = await closePeriod(WEEK_10, "WEEKLY");
    expect(summary).not.toBeNull();

    expect(summary!.eliminated.map((e) => e.userId)).not.toContain(weekly.safe);
    expect(summary!.covered).toContainEqual({ userId: weekly.covered, jokers: 2 });
    const spend = await db.jokerSpend.findFirstOrThrow({ where: { userId: weekly.covered } });
    expect(spend).toMatchObject({ coversYear: WEEK_YEAR, coversPeriod: 10, fromPeriod: 4, amount: 2 });

    expect(summary!.eliminated).toContainEqual({ userId: weekly.short, reason: "not-enough-jokers" });
    const status = await db.userChallengeStatus.findUniqueOrThrow({ where: { userId_year: { userId: weekly.short, year: WEEK_YEAR } } });
    expect(status).toMatchObject({ isEliminated: true, eliminationPeriod: 10 });
  }, 60_000);

  it("locks each week separately", async () => {
    expect(await closePeriod(WEEK_10, "WEEKLY")).toBeNull();
    const run = await db.cronRun.findUniqueOrThrow({ where: { type_year_period: { type: "month-end", year: WEEK_YEAR, period: 10 } } });
    expect(run.result).toMatchObject({ period: WEEK_10 });
  }, 60_000);
});
