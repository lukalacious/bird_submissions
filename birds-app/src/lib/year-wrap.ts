/**
 * Data behind the once-off 2026 "Year in Birds" wrap (/wrap).
 *
 * Pure (no Prisma) so the ranking rules are unit-tested. Rules agreed with Luke:
 * - "Birds" = real birds only (joker rows excluded), same as the leaderboard.
 * - A month's champion: most birds, then most jokers earned that month, then name.
 * - "Still in" = played (bird or joker row) in the latest month with any data.
 *   The isEliminated flag is not reliable for this. Everyone else dropped out
 *   at their last month played, and their line stops there.
 */

export interface WrapRow {
  userId: string;
  name: string;
  month: number; // 1-12
  birds: number; // real birds that month
  jokers: number; // jokers earned that month (tie-breaker)
  played: boolean; // any submission row that month (bird or joker)
}

export interface WrapPlayer {
  userId: string;
  name: string;
  /** index 0 = January; birds that month (0 when not played) */
  monthly: number[];
  /** running total; null after the player's last active month */
  cumulative: (number | null)[];
  total: number;
  lastActiveMonth: number;
  stillIn: boolean;
  monthsLed: number;
  monthsWon: number;
}

export interface MonthlyChampion {
  month: number;
  userId: string;
  name: string;
  birds: number;
  jokers: number;
  /** other players on the same bird count (beaten on the tie-break) */
  tiedWith: string[];
}

export interface LeadChange {
  month: number;
  fromName: string | null; // null for the first month
  toUserId: string;
  toName: string;
  total: number;
}

export interface YearWrap {
  /** 1..lastMonth, the months with any data */
  months: number[];
  lastMonth: number;
  /** sorted by final total desc, then name */
  players: WrapPlayer[];
  monthlyChampions: MonthlyChampion[];
  /** cumulative leader per month (same order as `months`) */
  leaders: { month: number; userId: string; name: string; total: number }[];
  leadChanges: LeadChange[];
  stillInCount: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

export function buildYearWrap(rows: WrapRow[]): YearWrap {
  const lastMonth = rows.reduce((m, r) => (r.played ? Math.max(m, r.month) : m), 0);
  const months = Array.from({ length: lastMonth }, (_, i) => i + 1);

  // Group rows per player
  const byUser = new Map<string, { name: string; rows: Map<number, WrapRow> }>();
  for (const r of rows) {
    if (!r.played && r.birds === 0) continue;
    const entry = byUser.get(r.userId) ?? { name: r.name, rows: new Map() };
    entry.rows.set(r.month, r);
    byUser.set(r.userId, entry);
  }

  const players: WrapPlayer[] = [...byUser.entries()].map(([userId, { name, rows: rs }]) => {
    const lastActiveMonth = Math.max(...[...rs.values()].filter((r) => r.played).map((r) => r.month), 0);
    const monthly = Array.from({ length: 12 }, (_, i) => rs.get(i + 1)?.birds ?? 0);
    let running = 0;
    const cumulative = monthly.map((b, i) => {
      if (i + 1 > lastActiveMonth) return null;
      running += b;
      return running;
    });
    return {
      userId,
      name,
      monthly,
      cumulative,
      total: running,
      lastActiveMonth,
      stillIn: lastMonth > 0 && lastActiveMonth === lastMonth,
      monthsLed: 0,
      monthsWon: 0,
    };
  });
  players.sort((a, b) => b.total - a.total || byName(a.name, b.name));
  const playerById = new Map(players.map((p) => [p.userId, p]));

  // Monthly champions: birds, then jokers earned, then name
  const monthlyChampions: MonthlyChampion[] = [];
  for (const m of months) {
    const contenders = rows
      .filter((r) => r.month === m && r.birds > 0)
      .sort((a, b) => b.birds - a.birds || b.jokers - a.jokers || byName(a.name, b.name));
    const top = contenders[0];
    if (!top) continue;
    monthlyChampions.push({
      month: m,
      userId: top.userId,
      name: top.name,
      birds: top.birds,
      jokers: top.jokers,
      tiedWith: contenders.slice(1).filter((r) => r.birds === top.birds).map((r) => r.name),
    });
    const p = playerById.get(top.userId);
    if (p) p.monthsWon += 1;
  }

  // Cumulative leader per month: birds to date, then jokers earned to date
  // (same tie-break as the monthly champion), then name. A leader tied on
  // both keeps the lead.
  const jokersToDate = new Map<string, number>();
  const leaders: YearWrap["leaders"] = [];
  const leadChanges: LeadChange[] = [];
  let current: WrapPlayer | null = null;
  for (const m of months) {
    for (const r of rows) {
      if (r.month === m) jokersToDate.set(r.userId, (jokersToDate.get(r.userId) ?? 0) + r.jokers);
    }
    const birdsAt = (p: WrapPlayer) => p.cumulative[m - 1] ?? 0;
    const jokersAt = (p: WrapPlayer) => jokersToDate.get(p.userId) ?? 0;
    const standing = players
      .filter((p) => p.cumulative[m - 1] !== null)
      .sort((a, b) => birdsAt(b) - birdsAt(a) || jokersAt(b) - jokersAt(a) || byName(a.name, b.name));
    if (standing.length === 0) continue;
    const bestTotal = birdsAt(standing[0]);
    const keeps =
      current !== null &&
      current.cumulative[m - 1] !== null &&
      birdsAt(current) === bestTotal &&
      jokersAt(current) === jokersAt(standing[0]);
    const leader: WrapPlayer = keeps ? current! : standing[0];
    if (leader !== current) {
      leadChanges.push({
        month: m,
        fromName: current?.name ?? null,
        toUserId: leader.userId,
        toName: leader.name,
        total: bestTotal,
      });
      current = leader;
    }
    leader.monthsLed += 1;
    leaders.push({ month: m, userId: leader.userId, name: leader.name, total: bestTotal });
  }

  return {
    months,
    lastMonth,
    players,
    monthlyChampions,
    leaders,
    leadChanges,
    stillInCount: players.filter((p) => p.stillIn).length,
  };
}
