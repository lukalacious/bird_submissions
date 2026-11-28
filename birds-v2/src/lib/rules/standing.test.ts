import { describe, expect, it } from "vitest";
import { emptyStreak, forecastStanding } from "./standing";

const joined = { isEliminated: false, eliminationPeriod: null, joinedPeriod: 1 };
const birds = (byMonth: Record<number, number>) => (m: number) => byMonth[m] ?? 0;
const base = { period: 5, threshold: 30, maxEmptyPeriods: 2 as number | null, poolFractions: true, jokerPeriods: [] };

describe("emptyStreak", () => {
  it("counts back to the joining month and stops at the first month with birds", () => {
    expect(emptyStreak(birds({ 3: 4 }), 5, 1)).toBe(2);
    expect(emptyStreak(birds({}), 5, 4)).toBe(2);
    expect(emptyStreak(birds({ 5: 1 }), 5, 1)).toBe(0);
  });
});

describe("forecastStanding", () => {
  it("reports eliminated players as out", () => {
    const status = { isEliminated: true, eliminationPeriod: 4, joinedPeriod: 1 };
    expect(forecastStanding({ ...base, status, birdsInPeriod: birds({}) })).toEqual({ kind: "out", eliminationPeriod: 4 });
  });

  it("exempts a player's first month", () => {
    expect(forecastStanding({ ...base, status: null, birdsInPeriod: birds({}) })).toEqual({ kind: "exempt" });
    expect(forecastStanding({ ...base, status: { ...joined, joinedPeriod: 5 }, birdsInPeriod: birds({}) })).toEqual({ kind: "exempt" });
  });

  it("is safe at the threshold, covered when jokers make up the gap", () => {
    expect(forecastStanding({ ...base, status: joined, birdsInPeriod: birds({ 5: 30 }) })).toEqual({ kind: "safe" });
    expect(
      forecastStanding({ ...base, status: joined, birdsInPeriod: birds({ 5: 27 }), jokerPeriods: [{ year: 2027, period: 2, available: 3.5 }] })
    ).toEqual({ kind: "covered", shortfall: 3 });
  });

  it("says how many more birds make a player safe when jokers fall short", () => {
    expect(
      forecastStanding({ ...base, status: joined, birdsInPeriod: birds({ 4: 30, 5: 20 }), jokerPeriods: [{ year: 2027, period: 2, available: 4 }] })
    ).toEqual({ kind: "at-risk", shortfall: 10, reason: "not-enough-jokers", birdsToSafety: 6 });
  });

  it("one bird breaks an empty-month streak when jokers cover the rest", () => {
    const jokerPeriods = [{ year: 2027, period: 1, available: 40 }];
    expect(forecastStanding({ ...base, status: joined, birdsInPeriod: birds({ 3: 30 }), jokerPeriods })).toEqual({
      kind: "at-risk",
      shortfall: 30,
      reason: "empty-periods",
      birdsToSafety: 1,
    });
    // with the v1 rule (no limit) the same player is simply covered
    expect(forecastStanding({ ...base, maxEmptyPeriods: null, status: joined, birdsInPeriod: birds({ 3: 30 }), jokerPeriods })).toEqual({
      kind: "covered",
      shortfall: 30,
    });
  });
});

describe("weekly seasons use the same rule", () => {
  it("an empty week after an empty week eliminates with a limit of 2, jokers or not", () => {
    const status = { isEliminated: false, eliminationPeriod: null, joinedPeriod: 1 };
    const s = forecastStanding({
      period: 12,
      threshold: 7,
      status,
      birdsInPeriod: (p) => (p >= 11 ? 0 : 7),
      jokerPeriods: [{ year: 2027, period: 3, available: 20 }],
      maxEmptyPeriods: 2,
      poolFractions: true,
    });
    expect(s).toEqual({ kind: "at-risk", shortfall: 7, reason: "empty-periods", birdsToSafety: 1 });
  });
});
