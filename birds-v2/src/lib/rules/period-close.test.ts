import { describe, expect, it } from "vitest";
import { periodsDue } from "./period-close";

const utc = (iso: string) => new Date(`${iso}Z`);
const timeZone = "Africa/Johannesburg";
const kindOf = (year: number) => (year >= 2027 ? "WEEKLY" : "MONTHLY") as "WEEKLY" | "MONTHLY";
const NOV = { year: 2026, period: 11 };

describe("periodsDue", () => {
  it("closes last month once its grace is over, and not before", () => {
    const base = { kinds: "MONTHLY" as const, graceHours: 48, timeZone, lastClosed: { year: 2026, period: 9 } };
    // October closes 3 Nov 00:00 SAST
    expect(periodsDue({ ...base, now: utc("2026-11-02T00:15:00") })).toEqual([]);
    expect(periodsDue({ ...base, now: utc("2026-11-03T00:15:00") })).toEqual([{ year: 2026, period: 10 }]);
  });

  it("is empty once the last period is closed", () => {
    expect(periodsDue({ now: utc("2026-12-05T00:15:00"), kinds: "MONTHLY", graceHours: 48, timeZone, lastClosed: NOV })).toEqual([]);
  });

  it("closes December 2026 as a month from inside weekly 2027", () => {
    // 3 Jan 2027 02:15 SAST: December's 48h grace ended at midnight; week 1 is still running
    expect(periodsDue({ now: utc("2027-01-03T00:15:00"), kinds: kindOf, graceHours: 48, timeZone, lastClosed: NOV })).toEqual([
      { year: 2026, period: 12 },
    ]);
  });

  it("doesn't skip December when its grace outlasts the 3-day first week", () => {
    const base = { kinds: kindOf, graceHours: 96, timeZone, lastClosed: NOV };
    // 5 Jan 02:15 SAST: December (grace to 5 Jan 00:00) is due; week 1 (ended 4 Jan) is still in grace
    expect(periodsDue({ ...base, now: utc("2027-01-05T00:15:00") })).toEqual([{ year: 2026, period: 12 }]);
    // had the cron missed until 9 Jan: December first, then week 1
    expect(periodsDue({ ...base, now: utc("2027-01-09T00:15:00") })).toEqual([
      { year: 2026, period: 12 },
      { year: 2027, period: 1 },
    ]);
  });

  it("catches up week by week after missed runs, oldest first", () => {
    expect(
      periodsDue({ now: utc("2027-02-03T00:15:00"), kinds: "WEEKLY", graceHours: 24, timeZone, lastClosed: { year: 2027, period: 2 } })
    ).toEqual([
      { year: 2027, period: 3 },
      { year: 2027, period: 4 },
      { year: 2027, period: 5 },
    ]);
  });

  it("on a database with no closed period, closes only the latest one", () => {
    expect(periodsDue({ now: utc("2027-02-03T00:15:00"), kinds: "WEEKLY", graceHours: 24, timeZone, lastClosed: null })).toEqual([
      { year: 2027, period: 5 },
    ]);
  });
});
