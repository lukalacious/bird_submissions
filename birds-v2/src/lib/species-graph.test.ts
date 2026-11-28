import { describe, expect, it } from "vitest";
import { biggestAt, buildGraph, growthAt, sizeAt, type GraphSighting } from "./species-graph";

const day = (d: number) => new Date(Date.UTC(2026, 10, d, 8)).toISOString();
const ms = (d: number) => Date.parse(day(d));
const s = (d: number, userId: string, name: string, over: Partial<GraphSighting> = {}): GraphSighting => ({
  userId,
  playerName: userId.toUpperCase(),
  speciesId: name.toLowerCase(),
  name,
  family: "Kingfishers",
  at: day(d),
  ...over,
});

const input = [
  s(1, "dale", "Malachite Kingfisher"),
  s(3, "thandi", "Malachite Kingfisher"),
  s(9, "sipho", "Malachite Kingfisher"),
  s(2, "dale", "Hamerkop", { family: "Hamerkop" }),
  s(8, "thandi", "Hamerkop", { family: "Hamerkop" }),
  s(5, "dale", "Mystery Warbler", { speciesId: null, family: null }),
];

describe("buildGraph", () => {
  it("makes one node per species, biggest first, with who logged it and when", () => {
    const g = buildGraph(input);
    expect(g.nodes.map((n) => [n.name, n.times.length])).toEqual([["Malachite Kingfisher", 3], ["Hamerkop", 2], ["Mystery Warbler", 1]]);
    expect(g.nodes[0].observers).toEqual(["DALE", "THANDI", "SIPHO"]);
    expect(g.nodes[0].times).toEqual([ms(1), ms(3), ms(9)]);
    expect([g.start, g.end, g.totalSpecies]).toEqual([ms(1), ms(9), 3]);
  });

  it("counts a player once per species, and keeps only the most seen when capped", () => {
    const g = buildGraph([...input, s(10, "dale", "Malachite Kingfisher")], 2);
    expect(g.nodes.map((n) => n.name)).toEqual(["Malachite Kingfisher", "Hamerkop"]);
    expect(g.nodes[0].times).toHaveLength(3);
    expect(g.totalSpecies).toBe(3);
  });

  it("is empty without sightings", () => {
    expect(buildGraph([])).toEqual({ nodes: [], start: 0, end: 0, totalSpecies: 0 });
  });
});

describe("growth over time", () => {
  const { nodes } = buildGraph(input);
  const [kingfisher, hamerkop] = nodes;

  it("sizes a node by how many players had it by then", () => {
    expect([0, 1, 3, 9, 30].map((d) => sizeAt(kingfisher, ms(d)))).toEqual([0, 1, 2, 3, 3]);
  });

  it("counts recent arrivals as growth", () => {
    const week = 7 * 86_400_000;
    expect(growthAt(kingfisher, ms(9), week)).toBe(2); // the 3rd and the 9th
    expect(growthAt(kingfisher, ms(20), week)).toBe(0);
  });

  it("ranks the biggest at a moment, the earlier one first on a tie", () => {
    expect(biggestAt(nodes, ms(2)).map((b) => b.node.name)).toEqual(["Malachite Kingfisher", "Hamerkop"]);
    expect(biggestAt(nodes, ms(8)).map((b) => [b.node.name, b.size])).toEqual([["Malachite Kingfisher", 2], ["Hamerkop", 2], ["Mystery Warbler", 1]]);
    expect(biggestAt(nodes, ms(0))).toEqual([]);
    expect(hamerkop.family).toBe("Hamerkop");
  });
});
