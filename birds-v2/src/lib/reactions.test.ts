import { describe, expect, it } from "vitest";
import { reactionPush, reactorNames, summariseReactions, type ReactionRow } from "./reactions";

const row = (submissionId: string, userId: string, kind: ReactionRow["kind"]): ReactionRow => ({ submissionId, userId, userName: userId.toUpperCase(), kind });

describe("summariseReactions", () => {
  it("adds up reactions on any bird in the outing and ignores other outings", () => {
    const r = summariseReactions([row("a", "dale", "NICE"), row("b", "thandi", "NICE"), row("z", "sipho", "CRACKER")], ["a", "b"], "me");
    expect(r.counts.NICE).toEqual({ count: 2, mine: false });
    expect(r.counts.CRACKER.count).toBe(0);
    expect(r.names).toEqual(["DALE", "THANDI"]);
  });

  it("counts a player once per kind when the outing grew between two taps", () => {
    const r = summariseReactions([row("a", "dale", "NICE"), row("b", "dale", "NICE"), row("b", "dale", "GRIPPED")], ["a", "b"], "me");
    expect(r.counts.NICE.count).toBe(1);
    expect(r.counts.GRIPPED.count).toBe(1);
    expect(r.names).toEqual(["DALE"]);
  });

  it("marks the viewer's own reactions and names them first, as You", () => {
    const r = summariseReactions([row("a", "dale", "CRACKER"), row("a", "me", "CRACKER")], ["a"], "me");
    expect(r.counts.CRACKER).toEqual({ count: 2, mine: true });
    expect(r.names).toEqual(["You", "DALE"]);
  });
});

describe("reactorNames", () => {
  it("lists up to three, then counts the rest", () => {
    expect(reactorNames([])).toBe("");
    expect(reactorNames(["Dale"])).toBe("Dale");
    expect(reactorNames(["You", "Dale"])).toBe("You and Dale");
    expect(reactorNames(["You", "Dale", "Thandi"])).toBe("You, Dale and Thandi");
    expect(reactorNames(["You", "Dale", "Thandi", "Sipho"])).toBe("You, Dale and 2 others");
  });
});

describe("reactionPush", () => {
  it("names a single bird, and counts several", () => {
    expect(reactionPush("Dale", "CRACKER", ["Narina Trogon"])).toEqual({
      title: "🔥 Dale calls it a cracker",
      body: "On your Narina Trogon.",
      url: "/sightings",
    });
    expect(reactionPush("Dale", "GRIPPED", ["a", "b", "c"]).body).toBe("On your 3 birds.");
  });
});
