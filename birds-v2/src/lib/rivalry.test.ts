import { describe, expect, it } from "vitest";
import { rivalryLine, type RivalRow } from "./rivalry";

const rows = (...birds: [string, number, boolean?][]): RivalRow[] =>
  birds.map(([name, monthBirds, out]) => ({ userId: name.toLowerCase(), name, monthBirds, isEliminated: !!out }));

describe("rivalryLine", () => {
  it("names the player just ahead and the gap", () => {
    expect(rivalryLine(rows(["Dale", 20], ["Thandi", 14], ["Me", 12]), "me", "November")).toBe("You're 3rd in November, 2 birds behind Thandi.");
    expect(rivalryLine(rows(["Dale", 13], ["Me", 12]), "me", "November")).toBe("You're 2nd in November, 1 bird behind Dale.");
  });

  it("handles the lead, alone or shared", () => {
    expect(rivalryLine(rows(["Me", 20], ["Dale", 17]), "me", "November")).toBe("You lead November by 3 birds, ahead of Dale.");
    expect(rivalryLine(rows(["Me", 20], ["Dale", 20], ["Thandi", 20]), "me", "November")).toBe("You share the lead in November with Dale and 1 more.");
    expect(rivalryLine(rows(["Me", 4]), "me", "November")).toBe("You lead November.");
  });

  it("nudges a player who hasn't started", () => {
    expect(rivalryLine(rows(["Dale", 3], ["Thandi", 1], ["Me", 0]), "me", "November")).toBe("2 clubmates have twitched in November. You haven't yet.");
    expect(rivalryLine(rows(["Me", 0]), "me", "November")).toBe("Nobody has twitched in November yet. Be first.");
  });

  it("skips eliminated players, and says nothing to one", () => {
    expect(rivalryLine(rows(["Dale", 30, true], ["Thandi", 14], ["Me", 12]), "me", "November")).toBe("You're 2nd in November, 2 birds behind Thandi.");
    expect(rivalryLine(rows(["Dale", 30], ["Me", 0, true]), "me", "November")).toBeNull();
  });

  it("gets 11th to 13th right", () => {
    const many = rows(...Array.from({ length: 11 }, (_, i): [string, number] => [`P${i}`, 30 - i]), ["Me", 1]);
    expect(rivalryLine(many, "me", "November")).toMatch(/^You're 12th in November/);
  });
});
