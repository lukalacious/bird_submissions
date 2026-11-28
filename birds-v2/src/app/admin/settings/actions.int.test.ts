/**
 * Saving game settings (npm run test:int): switching the season year must
 * not carry the numbers on screen into the other season, and a season with
 * birds keeps its period kind. Far-future seasons; Settings is restored.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/dal", () => ({ requireAdmin: async () => ({ id: "admin" }) }));

const { db } = await import("@/lib/db");
const { saveSettings } = await import("./actions");

const A = 2094; // monthly, 31 a month
const B = 2095; // weekly, 7 a week
const tag = `settings-${Date.now()}`;
let before: Awaited<ReturnType<typeof db.settings.findUnique>> = null;

const form = (values: Record<string, string>) => {
  const f = new FormData();
  const base = { graceHours: "48", checkInDeadlineDay: "7", poolFractionalJokers: "yes", maxEmptyPeriods: "2", rules: "" };
  for (const [k, v] of Object.entries({ ...base, ...values })) f.set(k, v);
  return f;
};

beforeAll(async () => {
  before = await db.settings.findUnique({ where: { id: "default" } });
  await db.settings.upsert({ where: { id: "default" }, create: { id: "default", currentYear: A }, update: { currentYear: A } });
  await db.season.createMany({
    data: [
      { year: A, periodKind: "MONTHLY", maxBirdsPerPeriod: 31, eliminationThreshold: 30 },
      { year: B, periodKind: "WEEKLY", maxBirdsPerPeriod: 7, eliminationThreshold: 7 },
    ],
  });
});

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { startsWith: tag } } });
  await db.season.deleteMany({ where: { year: { in: [A, B] } } });
  if (before) {
    const { id, updatedAt, ...data } = before;
    void id, updatedAt;
    await db.settings.update({ where: { id: "default" }, data });
  } else await db.settings.deleteMany({ where: { id: "default" } });
});

describe("saveSettings", () => {
  it("only switches season when the year changes, leaving the other season's rules alone", async () => {
    // the form still shows season A's monthly 31/30 when the admin types B's year
    const result = await saveSettings(null, form({ currentYear: String(B), periodKind: "MONTHLY", maxBirdsPerPeriod: "31", eliminationThreshold: "30" }));
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining(`Now on the ${B} season`) });
    expect((await db.settings.findUniqueOrThrow({ where: { id: "default" } })).currentYear).toBe(B);
    expect(await db.season.findUniqueOrThrow({ where: { year: B } })).toMatchObject({ periodKind: "WEEKLY", maxBirdsPerPeriod: 7, eliminationThreshold: 7 });
  }, 30_000);

  it("saves the season's own numbers once it is showing", async () => {
    const result = await saveSettings(null, form({ currentYear: String(B), periodKind: "WEEKLY", maxBirdsPerPeriod: "5", eliminationThreshold: "4" }));
    expect(result).toMatchObject({ ok: true });
    expect(await db.season.findUniqueOrThrow({ where: { year: B } })).toMatchObject({ periodKind: "WEEKLY", maxBirdsPerPeriod: 5, eliminationThreshold: 4 });
    expect(await db.season.findUniqueOrThrow({ where: { year: A } })).toMatchObject({ maxBirdsPerPeriod: 31 });
  }, 30_000);

  it("can switch during the first week, birds and all, then locks for the season", async () => {
    // 2095 starts on a Saturday: week 1 is Sat 1 - Sun 2 Jan, locked from Mon 3 Jan 00:00 SAST
    const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
    const email = `${tag}@example.test`;
    const user = await db.user.create({ data: { email, emailNormalized: email, identityCheckedAt: new Date() } });
    const bird = await db.bird.findFirstOrThrow({ select: { id: true, speciesId: true, regionId: true } });
    await db.submission.create({ data: { userId: user.id, birdId: bird.id, speciesId: bird.speciesId, regionId: bird.regionId, year: B, month: 1, period: 1 } });

    at(`${B}-01-02T10:00:00Z`); // Sunday 2 Jan, a bird already logged
    const inWeekOne = await saveSettings(null, form({ currentYear: String(B), periodKind: "MONTHLY", maxBirdsPerPeriod: "31", eliminationThreshold: "30" }));
    at(`${B}-01-02T22:00:00Z`); // Monday 3 Jan 00:00 SAST
    const afterWeekOne = await saveSettings(null, form({ currentYear: String(B), periodKind: "WEEKLY", maxBirdsPerPeriod: "7", eliminationThreshold: "7" }));
    vi.useRealTimers();

    expect(inWeekOne).toMatchObject({ ok: true });
    expect(afterWeekOne).toMatchObject({ ok: false, error: expect.stringContaining("stays monthly") });
    expect((await db.season.findUniqueOrThrow({ where: { year: B } })).periodKind).toBe("MONTHLY");
  }, 30_000);
});
