import { describe, expect, it } from "vitest";
import { goldenAnnouncement, remindersDue } from "./reminders";

const opts = { deadlineDay: 7, timeZone: "Africa/Johannesburg", kinds: "MONTHLY" as const };
const weekly = { ...opts, kinds: "WEEKLY" as const };
const at = (iso: string) => new Date(`${iso}Z`);

describe("remindersDue", () => {
  it("sends the month-end nudge once, 2–3 days before the end", () => {
    // October ends 31 Oct 22:00 UTC; 09:00 SAST on the 29th is 2 days 15h before
    expect(remindersDue(at("2026-10-29T07:00:00"), opts).periodEnd).toEqual({ year: 2026, period: 10 });
    expect(remindersDue(at("2026-10-28T07:00:00"), opts).periodEnd).toBeNull();
    expect(remindersDue(at("2026-10-30T07:00:00"), opts).periodEnd).toBeNull();
  });

  it("in a weekly season, nudges on the Friday before the week closes", () => {
    // week 3 of 2027 is Mon 11 – Sun 17 Jan; Friday 15 Jan 09:00 SAST
    expect(remindersDue(at("2027-01-15T07:00:00"), weekly).periodEnd).toEqual({ year: 2027, period: 3 });
    expect(remindersDue(at("2027-01-14T07:00:00"), weekly).periodEnd).toBeNull();
    expect(remindersDue(at("2027-01-16T07:00:00"), weekly).periodEnd).toBeNull();
  });

  it("sends the check-in nudge the day before last month's check-in closes", () => {
    // October's check-in closes 7 Nov 22:00 UTC
    expect(remindersDue(at("2026-11-06T07:00:00"), opts).checkIn).toEqual({ year: 2026, month: 10 });
    expect(remindersDue(at("2026-11-05T07:00:00"), opts).checkIn).toBeNull();
  });

  it("never nudges about the current month's check-in", () => {
    expect(remindersDue(at("2026-10-25T07:00:00"), opts).checkIn).toBeNull();
  });
});

describe("goldenAnnouncement", () => {
  it("names the birds and says whether the list is new or changed", () => {
    expect(goldenAnnouncement(11, ["Cape Gannet", "Hamerkop"], false)).toEqual({
      title: "November's golden birds are out",
      body: "Cape Gannet, Hamerkop. Each one is worth a bonus joker.",
      url: "/",
    });
    expect(goldenAnnouncement(1, ["A", "B", "C", "D", "E", "F"], true)).toMatchObject({
      title: "January's golden birds have changed",
      body: "A, B, C, D and 2 more. Each one is worth a bonus joker.",
    });
  });
});
