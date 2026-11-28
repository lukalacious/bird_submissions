#!/usr/bin/env node
/**
 * Replays the 2026 season under different joker policies.
 *
 * Input: a compact per-player-month JSON built from a READ-ONLY export of
 * v1 production (not committed; it holds player data). Shape per month:
 *   r  real birds (non-joker submissions)
 *   g  v1 group counts  {groupIdx: n}   (only n >= 2 kept)
 *   f  eBird family counts {familyIdx: n} (only n >= 2 kept)
 *   gj group jokers v1 stored, bj bonus jokers stored, u jokers spent (v1)
 *   bb bonus breakdown [[rule, value]]
 *
 *   node scripts/analysis/joker-replay-2026.mjs <compact.json> [out.json]
 *
 * Rules every scenario shares (they are the 2026 rules as written):
 * - target per month = MonthlySettings threshold (else Settings);
 * - every bird short of the target costs one joker;
 * - jokers earned in a month can be spent from the next month on, oldest first;
 * - not enough jokers -> eliminated that month;
 * - the month a player joins in is exempt.
 * November 2026 is still running, so the replay stops at October.
 */
import { readFileSync, writeFileSync } from "node:fs";

export const LAST_MONTH = 10;

// ---- group-joker formulas -------------------------------------------------
export const formulas = {
  /** 2026: 3 = 1 joker, +0.5 per extra bird */
  v1: (n) => (n < 3 ? 0 : 1 + (n - 3) * 0.5),
  /** 1 joker per full set of 5 in a family */
  per5: (n) => Math.floor(n / 5),
  /** 1 joker per full set of 4 */
  per4: (n) => Math.floor(n / 4),
  none: () => 0,
};

/** Bonus rules (Google Form + photos) after a policy's per-rule changes. */
function bonusFor(items, policy) {
  let total = 0;
  for (const [rule, value] of items) {
    const f = policy.bonusRule?.[rule];
    total += f ? f(value) : value;
  }
  return total;
}

/**
 * policy:
 *  basis        'g' (v1 groups) | 'f' (eBird families)
 *  formula      key of `formulas`
 *  groupCap     max group jokers per month (null = none)
 *  bonusRule    {ruleName: value => newValue}
 *  bonusCap     max bonus jokers per month (penalties still apply in full)
 *  expiry       months a joker stays usable after the month it was earned (null = season)
 *  spendCap     max jokers spent in one month; shortfall above it eliminates
 *  bankCap      max unspent jokers held (excess is lost at month end)
 *  emptyMonthOut  a month with zero birds eliminates regardless of jokers
 */
export function replay(data, policy) {
  const out = [];
  for (const p of data.players) {
    const lots = []; // {month, left}
    const rows = [];
    let eliminated = null;
    for (let m = p.j; m <= LAST_MONTH; m++) {
      const md = p.m[m] ?? { r: 0, g: {}, f: {}, bb: [] };
      const target = data.targets[m];
      const birds = Math.min(md.r, target);
      // spend first (only jokers from earlier months)
      const usable = lots.filter((l) => l.left > 0 && (policy.expiry == null || m - l.month <= policy.expiry));
      const available = round(usable.reduce((s, l) => s + l.left, 0));
      const shortfall = target - birds;
      let spent = 0;
      let status = "safe";
      // the period a player joins in doesn't count towards elimination (as in the app)
      if (shortfall > 0 && m === p.j) status = "exempt";
      else if (shortfall > 0) {
        const overCap = policy.spendCap != null && shortfall > policy.spendCap;
        const empty = policy.emptyMonthOut && birds === 0;
        if (overCap || empty || available < shortfall) {
          status = empty ? "out-empty" : overCap ? "out-cap" : "out-jokers";
        } else {
          let need = shortfall;
          for (const l of usable.sort((a, b) => a.month - b.month)) {
            const take = Math.min(l.left, need);
            l.left = round(l.left - take);
            need = round(need - take);
            if (need <= 0) break;
          }
          spent = shortfall;
          status = "covered";
        }
      }
      // expired lots are gone
      const expired = policy.expiry == null ? 0 : round(lots.filter((l) => m - l.month >= policy.expiry).reduce((s, l) => s + l.left, 0));
      if (policy.expiry != null) for (const l of lots) if (m - l.month >= policy.expiry) l.left = 0;
      // earn this month (usable from next month)
      const counts = Object.values(md[policy.basis] ?? {});
      let group = counts.reduce((s, n) => s + formulas[policy.formula](n), 0);
      if (policy.groupCap != null) group = Math.min(group, policy.groupCap);
      let bonus = bonusFor(md.bb ?? [], policy);
      if (policy.bonusCap != null) bonus = Math.min(bonus, policy.bonusCap);
      const earned = status.startsWith("out") ? 0 : round(group + bonus);
      if (earned !== 0) lots.push({ month: m, left: earned });
      // a penalty month (750 km) is a debt: it eats older jokers now and later earnings as they arrive
      settleNegative(lots);
      let held = round(lots.reduce((s, l) => s + Math.max(0, l.left), 0));
      let lostToCap = 0;
      if (policy.bankCap != null && held > policy.bankCap) {
        lostToCap = round(held - policy.bankCap);
        trimNewest(lots, lostToCap);
        held = policy.bankCap;
      }
      rows.push({ m, target, birds, shortfall, available, spent, status, group: round(group), bonus: round(bonus), held, expired, lostToCap });
      if (status.startsWith("out")) {
        eliminated = { month: m, reason: status };
        break;
      }
    }
    out.push({
      name: p.n,
      joined: p.j,
      eliminated,
      rows,
      earnedGroup: round(rows.reduce((s, r) => s + r.group, 0)),
      earnedBonus: round(rows.reduce((s, r) => s + r.bonus, 0)),
      spent: rows.reduce((s, r) => s + r.spent, 0),
      monthsCovered: rows.filter((r) => r.status === "covered").length,
      unused: rows.at(-1)?.held ?? 0,
    });
  }
  return out;
}

function settleNegative(lots) {
  const neg = lots.filter((l) => l.left < 0);
  for (const n of neg) {
    for (const l of lots) {
      if (n.left >= 0) break;
      if (l.left > 0) {
        const take = Math.min(l.left, -n.left);
        l.left = round(l.left - take);
        n.left = round(n.left + take);
      }
    }
  }
}

function trimNewest(lots, amount) {
  for (const l of [...lots].sort((a, b) => b.month - a.month)) {
    if (amount <= 0) break;
    if (l.left > 0) {
      const take = Math.min(l.left, amount);
      l.left = round(l.left - take);
      amount = round(amount - take);
    }
  }
}

const round = (n) => Math.round(n * 100) / 100;

// ---- scenarios ---------------------------------------------------------------
const halveBig = {
  "All within 15km": (v) => (v > 0 ? 2 : v),
  Lifers: (v) => Math.min(v, 2),
  Photos: (v) => Math.min(v, 1),
  "Golden birds": (v) => Math.min(v, 2),
};

export const scenarios = {
  asWritten: { label: "2026 rules as written (v1 groups)", basis: "g", formula: "v1" },
  families: { label: "2026 rules with eBird families (v2 today)", basis: "f", formula: "v1" },
  A: { label: "A · Sets of five", basis: "f", formula: "per5" },
  B: { label: "B · Bank cap of 15", basis: "f", formula: "v1", bankCap: 15 },
  C: { label: "C · Jokers expire after 3 months", basis: "f", formula: "v1", expiry: 3 },
  D: { label: "D · Balanced", basis: "f", formula: "per5", bankCap: 15, emptyMonthOut: true },
  E: { label: "E · Bonus only", basis: "f", formula: "none", bonusRule: halveBig },
};

// ---- CLI --------------------------------------------------------------------
if (import.meta.url === `file://${process.argv[1]}`) {
  const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const results = {};
  for (const [key, policy] of Object.entries(scenarios)) {
    const r = replay(data, policy);
    results[key] = { label: policy.label, players: r };
    const alive = r.filter((p) => !p.eliminated);
    console.log(`\n${policy.label}`);
    console.log(`  still in after Oct: ${alive.length}  [${alive.map((p) => p.name).join(", ")}]`);
    const sum = (k) => round(r.reduce((s, p) => s + p[k], 0));
    console.log(`  earned group ${sum("earnedGroup")}  bonus ${sum("earnedBonus")}  spent ${sum("spent")}  unused ${round(alive.reduce((s, p) => s + p.unused, 0))}`);
    console.log(`  out: ${r.filter((p) => p.eliminated).map((p) => `${p.name} m${p.eliminated.month}${p.eliminated.reason === "out-jokers" ? "" : " (" + p.eliminated.reason + ")"}`).join(", ")}`);
  }
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(results, null, 1));
}
