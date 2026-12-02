import { describe, expect, it } from "vitest";
import { buildYearWrap, type WrapRow } from "./year-wrap";

const row = (userId: string, month: number, birds: number, jokers = 0, played = true): WrapRow => ({
  userId,
  name: userId.toUpperCase(),
  month,
  birds,
  jokers,
  played,
});

describe("buildYearWrap", () => {
  it("breaks a monthly tie on jokers earned, then name, and lists the tied players", () => {
    const w = buildYearWrap([row("a", 1, 30, 1), row("b", 1, 30, 4), row("c", 1, 30, 4), row("d", 1, 20, 9)]);
    expect(w.monthlyChampions[0]).toMatchObject({ month: 1, userId: "b", birds: 30, jokers: 4 });
    expect(w.monthlyChampions[0].tiedWith).toEqual(["C", "A"]);
  });

  it("counts only months up to the last month with data", () => {
    const w = buildYearWrap([row("a", 1, 10), row("a", 2, 10), row("a", 3, 10)]);
    expect(w.months).toEqual([1, 2, 3]);
    expect(w.lastMonth).toBe(3);
  });

  it("stops a player's cumulative line after their last active month", () => {
    const w = buildYearWrap([row("a", 1, 10), row("a", 2, 5), row("b", 1, 1), row("b", 2, 1), row("b", 3, 1)]);
    const a = w.players.find((p) => p.userId === "a")!;
    expect(a.cumulative.slice(0, 4)).toEqual([10, 15, null, null]);
    expect(a.lastActiveMonth).toBe(2);
    expect(a.stillIn).toBe(false);
    expect(w.players.find((p) => p.userId === "b")!.stillIn).toBe(true);
  });

  it("treats a joker-only month as played (still in) but adds no birds", () => {
    const w = buildYearWrap([row("a", 1, 10), row("a", 2, 0, 0, true), row("b", 2, 5)]);
    const a = w.players.find((p) => p.userId === "a")!;
    expect(a.stillIn).toBe(true);
    expect(a.cumulative.slice(0, 2)).toEqual([10, 10]);
    expect(w.stillInCount).toBe(2);
  });

  it("records lead changes and months led", () => {
    const w = buildYearWrap([
      row("a", 1, 30), row("b", 1, 10),
      row("a", 2, 0, 0, true), row("b", 2, 25),
      row("a", 3, 10), row("b", 3, 10),
    ]);
    expect(w.leadChanges.map((c) => [c.month, c.fromName, c.toName])).toEqual([
      [1, null, "A"],
      [2, "A", "B"],
    ]);
    expect(w.players.find((p) => p.userId === "b")!.monthsLed).toBe(2);
  });

  it("breaks a race tie on jokers earned to date, not the alphabet", () => {
    const w = buildYearWrap([row("a", 1, 31, 2), row("z", 1, 31, 9), row("a", 2, 10, 9), row("z", 2, 10, 0)]);
    // Jan: tied on 31, Z has more jokers. Feb: tied on 41, jokers 11 vs 9 -> A
    expect(w.leaders.map((l) => l.userId)).toEqual(["z", "a"]);
  });

  it("lets the current leader keep the lead on a full tie", () => {
    const w = buildYearWrap([row("b", 1, 10), row("a", 1, 5), row("b", 2, 0, 0, true), row("a", 2, 5)]);
    expect(w.leaders.map((l) => l.userId)).toEqual(["b", "b"]);
    expect(w.leadChanges).toHaveLength(1);
  });

  it("sorts players by final total, then name", () => {
    const w = buildYearWrap([row("b", 1, 5), row("a", 1, 5), row("c", 1, 9)]);
    expect(w.players.map((p) => p.userId)).toEqual(["c", "a", "b"]);
  });

  it("handles no data", () => {
    const w = buildYearWrap([]);
    expect(w).toMatchObject({ months: [], players: [], monthlyChampions: [], leadChanges: [], stillInCount: 0 });
  });
});
