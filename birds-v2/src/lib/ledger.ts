import "server-only";
import { db } from "@/lib/db";

export interface LedgerPeriod {
  /** month or week, per the season */
  period: number;
  groupJokers: number;
  bonusJokers: number;
  bonusLines: { rule: string; value: number }[];
  used: number;
  /** joker spends covering this period's shortfall, and where they came from */
  coveredBy: { fromPeriod: number; amount: number }[];
}

/** A player's joker story for one season, in two queries. */
export async function getJokerLedger(userId: string, year: number) {
  const [rows, spends] = await Promise.all([
    db.userJoker.findMany({ where: { userId, year }, orderBy: { period: "asc" } }),
    db.jokerSpend.findMany({ where: { userId, coversYear: year }, orderBy: { createdAt: "asc" } }),
  ]);
  const periods = new Map<number, LedgerPeriod>();
  const get = (period: number) => {
    if (!periods.has(period)) periods.set(period, { period, groupJokers: 0, bonusJokers: 0, bonusLines: [], used: 0, coveredBy: [] });
    return periods.get(period)!;
  };
  for (const r of rows) {
    Object.assign(get(r.period), {
      groupJokers: r.jokers,
      bonusJokers: r.bonusJokers,
      bonusLines: Array.isArray(r.bonusBreakdown) ? (r.bonusBreakdown as LedgerPeriod["bonusLines"]) : [],
      used: r.usedJokers,
    });
  }
  for (const s of spends) get(s.coversPeriod).coveredBy.push({ fromPeriod: s.fromPeriod, amount: s.amount });

  const ledger = [...periods.values()].sort((a, b) => b.period - a.period);
  const earned = rows.reduce((sum, r) => sum + r.totalJokers, 0);
  const used = rows.reduce((sum, r) => sum + r.usedJokers, 0);
  return { ledger, earned, used };
}
