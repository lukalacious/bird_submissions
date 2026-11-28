import type { Standing } from "@/lib/rules/standing";

const birds = (n: number) => `${n} ${n === 1 ? "bird" : "birds"}`;

/** One admin-facing sentence for a period-end forecast ("month" or "week" in `noun`). */
export function describeStanding(s: Standing, birdCount: number, threshold: number, periodName: string, noun = "month"): string {
  switch (s.kind) {
    case "out":
      return "Out of this season.";
    case "exempt":
      return `First ${noun}: ${birds(birdCount)} so far, and it doesn't count towards elimination.`;
    case "safe":
      return `Safe for ${periodName} with ${birds(birdCount)} (needs ${threshold}).`;
    case "covered":
      return `${birds(birdCount)} in ${periodName}, ${s.shortfall} short of ${threshold}. Jokers cover it at ${noun}-end.`;
    case "at-risk":
      return s.reason === "empty-periods"
        ? `No birds for too many ${noun}s in a row. Out at ${noun}-end unless they twitch ${birds(s.birdsToSafety)}.`
        : `${birds(birdCount)} in ${periodName}, ${s.shortfall} short of ${threshold}, and not enough jokers. Out at ${noun}-end unless they twitch ${s.birdsToSafety} more.`;
  }
}

export const STANDING_LABEL: Record<Standing["kind"], string> = {
  out: "Out",
  exempt: "First period",
  safe: "Safe",
  covered: "Jokers cover it",
  "at-risk": "At risk",
};
