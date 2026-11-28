import { describe, expect, it } from "vitest";
import {
  bonusPeriodFor,
  calendarMonthFor,
  getChallengePeriod,
  isPeriodOpen,
  nextPeriod,
  openPeriods,
  periodDays,
  periodEnd,
  periodLabel,
  periodLength,
  periodOfDay,
  periodsInSeason,
  periodStart,
  previousPeriod,
  isSeasonKindLocked,
  seasonKindLocksAt,
  seasonStarted,
} from "./challenge-time";

// SAST is UTC+2 all year (no DST)
const utc = (iso: string) => new Date(`${iso}Z`);
const W = "WEEKLY" as const;
const M = "MONTHLY" as const;

describe("weekly calendar, 2027 (1 Jan is a Friday)", () => {
  it("week 1 is the partial week Fri 1 – Sun 3 Jan", () => {
    expect(periodDays({ year: 2027, period: 1 }, W)).toEqual({
      first: { year: 2027, month: 1, day: 1 },
      last: { year: 2027, month: 1, day: 3 },
    });
    expect(periodLength({ year: 2027, period: 1 }, W)).toBe(3);
  });

  it("week 2 is Mon 4 – Sun 10 Jan", () => {
    expect(periodDays({ year: 2027, period: 2 }, W)).toEqual({
      first: { year: 2027, month: 1, day: 4 },
      last: { year: 2027, month: 1, day: 10 },
    });
  });

  it("the last week is Mon 27 – Fri 31 Dec, week 53", () => {
    expect(periodsInSeason(2027, W)).toBe(53);
    expect(periodDays({ year: 2027, period: 53 }, W)).toEqual({
      first: { year: 2027, month: 12, day: 27 },
      last: { year: 2027, month: 12, day: 31 },
    });
    expect(periodLength({ year: 2027, period: 53 }, W)).toBe(5);
  });

  it("weeks cover the year exactly once", () => {
    let days = 0;
    for (let p = 1; p <= periodsInSeason(2027, W); p++) days += periodLength({ year: 2027, period: p }, W);
    expect(days).toBe(365);
  });

  it("maps days to weeks", () => {
    expect(periodOfDay({ year: 2027, month: 1, day: 3 }, W)).toEqual({ year: 2027, period: 1 });
    expect(periodOfDay({ year: 2027, month: 1, day: 4 }, W)).toEqual({ year: 2027, period: 2 });
    expect(periodOfDay({ year: 2027, month: 12, day: 31 }, W)).toEqual({ year: 2027, period: 53 });
  });
});

describe("weekly calendar, other years", () => {
  it("has no partial first week when 1 Jan is a Monday (2029)", () => {
    expect(periodLength({ year: 2029, period: 1 }, W)).toBe(7);
    expect(periodsInSeason(2029, W)).toBe(53); // 52 full weeks + Mon 31 Dec
  });

  it("has 54 weeks in a leap year that starts on a Sunday (2040)", () => {
    // 2040: leap year, 1 Jan is a Sunday → 1 + 52 full weeks + Mon 31 Dec
    expect(periodsInSeason(2040, W)).toBe(54);
    let days = 0;
    for (let p = 1; p <= 54; p++) days += periodLength({ year: 2040, period: p }, W);
    expect(days).toBe(366);
  });
});

describe("monthly periods are months", () => {
  it("periodOfDay, days and length", () => {
    expect(periodOfDay({ year: 2027, month: 2, day: 14 }, M)).toEqual({ year: 2027, period: 2 });
    expect(periodLength({ year: 2028, period: 2 }, M)).toBe(29);
    expect(periodsInSeason(2027, M)).toBe(12);
  });

  it("labels by month name", () => {
    expect(periodLabel({ year: 2027, period: 3 }, M)).toBe("March");
  });
});

describe("getChallengePeriod", () => {
  it("is week 2 at 00:30 SAST on Monday 4 Jan (22:30 UTC Sunday)", () => {
    expect(getChallengePeriod(utc("2027-01-03T22:30:00"), W)).toEqual({ year: 2027, period: 2 });
  });

  it("is still week 1 one second before SAST midnight", () => {
    expect(getChallengePeriod(utc("2027-01-03T21:59:59"), W)).toEqual({ year: 2027, period: 1 });
  });

  it("monthly matches getChallengeMonth", () => {
    expect(getChallengePeriod(utc("2026-10-31T22:30:00"), M)).toEqual({ year: 2026, period: 11 });
  });
});

describe("period arithmetic", () => {
  it("wraps seasons in both directions", () => {
    expect(previousPeriod({ year: 2027, period: 1 }, W)).toEqual({ year: 2026, period: 53 });
    expect(nextPeriod({ year: 2027, period: 53 }, W)).toEqual({ year: 2028, period: 1 });
    expect(previousPeriod({ year: 2027, period: 1 }, M)).toEqual({ year: 2026, period: 12 });
  });

  it("starts and ends at SAST midnight", () => {
    expect(periodStart({ year: 2027, period: 2 }, W)).toEqual(utc("2027-01-03T22:00:00"));
    expect(periodEnd({ year: 2027, period: 2 }, W)).toEqual(utc("2027-01-10T22:00:00"));
    expect(periodEnd({ year: 2027, period: 53 }, W)).toEqual(utc("2027-12-31T22:00:00"));
  });
});

describe("open periods and grace", () => {
  const week2 = { year: 2027, period: 2 };

  it("closes a week at Sunday midnight with no grace", () => {
    expect(isPeriodOpen(week2, { kind: W, now: utc("2027-01-10T21:59:59") })).toBe(true);
    expect(isPeriodOpen(week2, { kind: W, now: utc("2027-01-10T22:00:00") })).toBe(false);
  });

  it("keeps last week open for 24 hours of grace, newest first", () => {
    const mondayEvening = utc("2027-01-11T20:00:00");
    expect(openPeriods({ kind: W, now: mondayEvening, graceHours: 24 })).toEqual([{ year: 2027, period: 3 }, week2]);
    const tuesday = utc("2027-01-11T22:00:00");
    expect(openPeriods({ kind: W, now: tuesday, graceHours: 24 })).toEqual([{ year: 2027, period: 3 }]);
  });
});

describe("calendarMonthFor", () => {
  // week 5 of 2027 is Mon 25 – Sun 31 Jan; week 9 is Mon 22 Feb – Sun 28 Feb; week 10 starts 1 Mar
  it("is today's month while the period runs", () => {
    expect(calendarMonthFor({ year: 2027, period: 5 }, W, utc("2027-01-27T10:00:00"))).toEqual({ year: 2027, month: 1 });
  });

  it("is the period's last month when logged during grace", () => {
    // Monday 1 Feb, adding to week 5 (ends 31 Jan)
    expect(calendarMonthFor({ year: 2027, period: 5 }, W, utc("2027-02-01T08:00:00"))).toEqual({ year: 2027, month: 1 });
  });

  it("splits a week that crosses a month end by day", () => {
    // week 18 of 2027: Mon 26 Apr – Sun 2 May
    expect(calendarMonthFor({ year: 2027, period: 18 }, W, utc("2027-04-29T10:00:00"))).toEqual({ year: 2027, month: 4 });
    expect(calendarMonthFor({ year: 2027, period: 18 }, W, utc("2027-05-01T10:00:00"))).toEqual({ year: 2027, month: 5 });
  });
});

describe("bonusPeriodFor", () => {
  it("is the month itself in a monthly season", () => {
    expect(bonusPeriodFor({ year: 2027, month: 4 }, M)).toEqual({ year: 2027, period: 4 });
  });

  it("is the week holding the month's last day in a weekly season", () => {
    // 31 Jan 2027 is a Sunday → week 5; 30 Apr 2027 is a Friday → week 18
    expect(bonusPeriodFor({ year: 2027, month: 1 }, W)).toEqual({ year: 2027, period: 5 });
    expect(bonusPeriodFor({ year: 2027, month: 4 }, W)).toEqual({ year: 2027, period: 18 });
  });
});

describe("periodLabel", () => {
  it("names weeks with their dates", () => {
    expect(periodLabel({ year: 2027, period: 1 }, W)).toBe("Week 1 · 1–3 Jan");
    expect(periodLabel({ year: 2027, period: 18 }, W)).toBe("Week 18 · 26 Apr–2 May");
  });
});

describe("a monthly season followed by a weekly one", () => {
  const kindOf = (year: number) => (year >= 2027 ? "WEEKLY" : "MONTHLY") as "WEEKLY" | "MONTHLY";

  it("steps from week 1 of 2027 back to December 2026", () => {
    expect(previousPeriod({ year: 2027, period: 1 }, kindOf)).toEqual({ year: 2026, period: 12 });
    expect(nextPeriod({ year: 2026, period: 12 }, kindOf)).toEqual({ year: 2027, period: 1 });
  });

  it("keeps December 2026 open through its grace window on 1 Jan 2027", () => {
    // 1 Jan 2027 10:00 SAST, 48h grace on December
    expect(openPeriods({ kind: kindOf, now: utc("2027-01-01T08:00:00"), graceHours: 48 })).toEqual([
      { year: 2027, period: 1 },
      { year: 2026, period: 12 },
    ]);
  });
});

describe("seasonStarted", () => {
  it("flips at SAST midnight on 1 January", () => {
    expect(seasonStarted(2027, utc("2026-12-31T21:59:59"))).toBe(false);
    expect(seasonStarted(2027, utc("2026-12-31T22:00:00"))).toBe(true);
  });
});

describe("openPeriods with a grace longer than the next period", () => {
  const kindOf = (year: number) => (year >= 2027 ? "WEEKLY" : "MONTHLY") as "WEEKLY" | "MONTHLY";

  it("keeps December open in week 2 when grace outlasts the 3-day first week", () => {
    // Monday 4 Jan 2027, 10:00 SAST; December closes 5 Jan 00:00 with 96h grace
    expect(openPeriods({ kind: kindOf, now: utc("2027-01-04T08:00:00"), graceHours: 96 })).toEqual([
      { year: 2027, period: 2 },
      { year: 2027, period: 1 },
      { year: 2026, period: 12 },
    ]);
  });

  it("keeps last week open through a whole week of grace", () => {
    expect(openPeriods({ kind: "WEEKLY", now: utc("2027-01-20T08:00:00"), graceHours: 168 })).toEqual([
      { year: 2027, period: 4 },
      { year: 2027, period: 3 },
    ]);
  });
});

describe("season kind lock", () => {
  it("locks at the end of the first week: Monday 4 Jan 2027 00:00 SAST", () => {
    expect(seasonKindLocksAt(2027)).toEqual(utc("2027-01-03T22:00:00"));
    expect(isSeasonKindLocked(2027, utc("2026-12-31T08:00:00"))).toBe(false);
    expect(isSeasonKindLocked(2027, utc("2027-01-03T21:59:59"))).toBe(false);
    expect(isSeasonKindLocked(2027, utc("2027-01-03T22:00:00"))).toBe(true);
  });

  it("is a full first week when 1 Jan is a Monday (2029)", () => {
    expect(seasonKindLocksAt(2029)).toEqual(utc("2029-01-07T22:00:00"));
  });

  it("needs no re-filing: every day of week 1 is period 1 as a month too", () => {
    for (const day of [1, 2, 3]) {
      expect(periodOfDay({ year: 2027, month: 1, day }, "WEEKLY").period).toBe(1);
      expect(periodOfDay({ year: 2027, month: 1, day }, "MONTHLY").period).toBe(1);
    }
  });
});
