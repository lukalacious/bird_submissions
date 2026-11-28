/**
 * Twitching in a weekly season (npm run test:int): birds land in the week,
 * keep their calendar month, the cap is per week, and family jokers are
 * counted per week. A far-future season, with the clock pinned to a Wednesday.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn() }));
const player = { id: "", role: "USER", username: null };
vi.mock("@/lib/dal", () => ({ requirePlayer: async () => player }));

const { db } = await import("@/lib/db");
const { getChallengePeriod } = await import("@/lib/challenge-time");
const { submitBirds } = await import("./actions");

const YEAR = 2096;
// Wednesday 7 March 2096, 10:00 SAST
const NOW = new Date("2096-03-07T08:00:00Z");
const tag = `weekly-${Date.now()}`;
let regionId = "";
let family: string[] = []; // three birds of one family, one region
let other = ""; // a fourth bird in the same region

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await db.season.create({ data: { year: YEAR, periodKind: "WEEKLY", maxBirdsPerPeriod: 3, eliminationThreshold: 3 } });
  const email = `${tag}@example.test`;
  player.id = (await db.user.create({ data: { email, emailNormalized: email, identityCheckedAt: new Date() } })).id;

  // a family with three species listed in one region, and one bird outside it
  const birds = await db.bird.findMany({
    where: { species: { groupId: { not: null } } },
    select: { id: true, regionId: true, speciesId: true, species: { select: { groupId: true } } },
    take: 2000,
  });
  const byKey = new Map<string, typeof birds>();
  for (const b of birds) {
    const key = `${b.regionId}|${b.species.groupId}`;
    const list = byKey.get(key) ?? [];
    if (!list.some((x) => x.speciesId === b.speciesId)) byKey.set(key, [...list, b]);
  }
  const [key, trio] = [...byKey.entries()].find(([, list]) => list.length >= 3)!;
  regionId = trio[0].regionId;
  family = trio.slice(0, 3).map((b) => b.id);
  other = birds.find((b) => b.regionId === regionId && `${b.regionId}|${b.species.groupId}` !== key)!.id;
});

afterAll(async () => {
  vi.useRealTimers();
  await db.user.deleteMany({ where: { email: { startsWith: tag } } });
  await db.season.deleteMany({ where: { year: YEAR } });
});

const add = (birdIds: string[]) => submitBirds({ regionId, target: "current", birdIds, liferBirdIds: [], customNames: [] });

describe("twitching in a weekly season", () => {
  it("files birds under this week and the calendar month, with family jokers for next week", async () => {
    const week = getChallengePeriod(NOW, "WEEKLY");
    expect(await add(family)).toEqual({ ok: true, message: "3 birds added. +1 joker for next week." });

    const rows = await db.submission.findMany({ where: { userId: player.id } });
    expect(rows.map((r) => [r.year, r.period, r.month])).toEqual(Array(3).fill([YEAR, week.period, 3]));
    const jokers = await db.userJoker.findUniqueOrThrow({ where: { userId_year_period: { userId: player.id, ...week } } });
    expect(jokers.jokers).toBe(1);
  }, 30_000);

  it("caps the week, not the month", async () => {
    expect(await add([other])).toEqual({ ok: false, error: "You can add 0 more birds this week." });
  }, 30_000);
});
