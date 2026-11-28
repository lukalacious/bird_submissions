import { describe, expect, it } from "vitest";
import { resolveMonthRules, resolvePeriodRules } from "./month-rules";

const season = { maxBirdsPerPeriod: 31, eliminationThreshold: 31 };

describe("resolveMonthRules", () => {
  it("uses the season values when the month has no override", () => {
    expect(resolveMonthRules(season, null)).toEqual({ maxBirds: 31, eliminationThreshold: 31 });
  });

  it("a capped month with no threshold of its own needs its cap, not the season's 31", () => {
    expect(resolveMonthRules(season, { maxBirdsPerPeriod: 30, eliminationThreshold: null })).toEqual({ maxBirds: 30, eliminationThreshold: 30 });
  });

  it("keeps an explicit monthly threshold", () => {
    expect(resolveMonthRules(season, { maxBirdsPerPeriod: 28, eliminationThreshold: 25 })).toEqual({ maxBirds: 28, eliminationThreshold: 25 });
  });

  it("never asks for more birds than the month allows", () => {
    expect(resolveMonthRules(season, { maxBirdsPerPeriod: 28, eliminationThreshold: 30 })).toEqual({ maxBirds: 28, eliminationThreshold: 28 });
    expect(resolveMonthRules({ maxBirdsPerPeriod: 30, eliminationThreshold: 31 }, null)).toEqual({ maxBirds: 30, eliminationThreshold: 30 });
  });
});

describe("resolvePeriodRules", () => {
  const weekly = { maxBirdsPerPeriod: 7, eliminationThreshold: 7 };

  it("is resolveMonthRules for a monthly season", () => {
    expect(resolvePeriodRules({ kind: "MONTHLY", season, monthly: { maxBirdsPerPeriod: 28, eliminationThreshold: null } })).toEqual({
      maxBirds: 28,
      eliminationThreshold: 28,
    });
  });

  it("uses the weekly values for a full week", () => {
    expect(resolvePeriodRules({ kind: "WEEKLY", season: weekly, days: 7 })).toEqual({ maxBirds: 7, eliminationThreshold: 7 });
  });

  it("pro-rates partial weeks: 3 days of a 7-a-week season need 3, 5 days need 5", () => {
    expect(resolvePeriodRules({ kind: "WEEKLY", season: weekly, days: 3 })).toEqual({ maxBirds: 3, eliminationThreshold: 3 });
    expect(resolvePeriodRules({ kind: "WEEKLY", season: weekly, days: 5 })).toEqual({ maxBirds: 5, eliminationThreshold: 5 });
  });

  it("rounds other weekly targets and never asks for more than the cap", () => {
    expect(resolvePeriodRules({ kind: "WEEKLY", season: { maxBirdsPerPeriod: 10, eliminationThreshold: 12 }, days: 3 })).toEqual({
      maxBirds: 4,
      eliminationThreshold: 4,
    });
  });

  it("a one-day week still allows a bird", () => {
    expect(resolvePeriodRules({ kind: "WEEKLY", season: { maxBirdsPerPeriod: 3, eliminationThreshold: 3 }, days: 1 })).toEqual({
      maxBirds: 1,
      eliminationThreshold: 0,
    });
  });
});
