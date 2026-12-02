/**
 * ONE-OFF (2 Dec 2026): move November birds that landed in December because
 * the month closed at midnight SAST while players abroad were still in
 * 30 Nov local time (and late November submissions made on 1–2 Dec).
 *
 * No rule/feature change — data fix only.
 *
 * Usage (needs DATABASE_URL):
 *   # 1. Who has early-December rows? (default cutoff 2026-12-01T10:00:00Z = 12:00 SAST)
 *   npx tsx scripts/move-dec-to-nov-2026.ts --find [--before=<ISO>] [--name=dale]
 *
 *   # 2. Dry run for specific users (all their Dec rows, or only rows created before --before)
 *   npx tsx scripts/move-dec-to-nov-2026.ts --emails=a@x.com,b@y.com [--before=<ISO>]
 *
 *   # 3. Execute
 *   npx tsx scripts/move-dec-to-nov-2026.ts --emails=a@x.com [--before=<ISO>] --apply
 *
 * Per user, in one transaction:
 *   1. Submission rows 2026-12 -> 2026-11 (joker rows renumbered after Nov's own).
 *   2. Undo the Nov elimination_check outcome if Nov now meets the threshold
 *      (reinstate, or refund the auto-spent joker).
 *   3. Move any usedJokers sitting on the Nov UserJoker (spent by Dec joker
 *      plays that are now Nov plays) onto earlier months with free jokers.
 * Then group jokers are recalculated for Nov and Dec.
 *
 * Checks (with --apply the user is skipped if any fails):
 *   - no (userId, regionId, birdName, 2026, 11) collision
 *   - Nov count after move <= Nov cap
 *   - enough free jokers in months < 11 to re-source Nov's usedJokers
 *     (override with --allow-joker-shortfall)
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { recalculateGroupJokers } from "../src/lib/joker-groups";
import { getDaysInMonth, getMonthlySettings } from "../src/lib/settings-utils";

const prisma = new PrismaClient();

const YEAR = 2026;
const FROM = 12;
const TO = 11;
const DEFAULT_FIND_CUTOFF = "2026-12-01T10:00:00Z"; // 12:00 SAST on 1 Dec

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const FIND = process.argv.includes("--find");
const ALLOW_SHORTFALL = process.argv.includes("--allow-joker-shortfall");
const BEFORE = arg("before") ? new Date(arg("before")!) : null;
const EMAILS = (arg("emails") ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

type Tx = Prisma.TransactionClient;
type EliminationResult = { userId: string; action: string; submissions: number };

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

async function find() {
  const cutoff = BEFORE ?? new Date(DEFAULT_FIND_CUTOFF);
  console.log(`Users with ${YEAR}-${FROM} submissions created before ${cutoff.toISOString()}:\n`);

  const rows = await prisma.submission.groupBy({
    by: ["userId"],
    where: { year: YEAR, month: FROM, createdAt: { lt: cutoff } },
    _count: true,
    _min: { createdAt: true },
    _max: { createdAt: true },
  });
  const nameFilter = arg("name") ?? "dale";
  const named = await prisma.user.findMany({
    where: {
      OR: [
        { name: { contains: nameFilter, mode: "insensitive" } },
        { username: { contains: nameFilter, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  const ids = [...new Set([...rows.map((r) => r.userId), ...named.map((u) => u.id)])];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, username: true, email: true },
  });

  for (const u of users) {
    const r = rows.find((x) => x.userId === u.id);
    const [nov, dec] = await Promise.all([
      prisma.submission.count({ where: { userId: u.id, year: YEAR, month: TO } }),
      prisma.submission.count({ where: { userId: u.id, year: YEAR, month: FROM } }),
    ]);
    console.log(
      `${u.name ?? "-"} (${u.username ?? "-"}) <${u.email}>\n` +
        `   Nov rows: ${nov}   Dec rows: ${dec}` +
        (r
          ? `   early-Dec rows: ${r._count}  (${r._min.createdAt?.toISOString()} … ${r._max.createdAt?.toISOString()})`
          : `   (matched by name "${nameFilter}")`)
    );
  }
  if (users.length === 0) console.log("(none)");
}

async function processUser(
  email: string,
  ctx: { cap: number; threshold: number; elimination: Map<string, EliminationResult> }
) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
  console.log(`\n==== ${email} (${user?.name ?? "?"}) ====`);
  if (!user) {
    console.log("  ✗ user not found");
    return;
  }
  const userId = user.id;

  const toMove = await prisma.submission.findMany({
    where: { userId, year: YEAR, month: FROM, ...(BEFORE ? { createdAt: { lt: BEFORE } } : {}) },
    orderBy: { createdAt: "asc" },
  });
  const decRemaining = await prisma.submission.count({
    where: { userId, year: YEAR, month: FROM, id: { notIn: toMove.map((s) => s.id) } },
  });
  const novExisting = await prisma.submission.findMany({ where: { userId, year: YEAR, month: TO } });

  console.log(`  Rows to move (${toMove.length})${BEFORE ? ` created before ${BEFORE.toISOString()}` : ""}:`);
  for (const s of toMove) {
    console.log(`    ${s.createdAt.toISOString()}  ${s.isJokerSubmission ? "[joker] " : ""}${s.birdName}`);
  }
  console.log(`  Dec rows staying in Dec: ${decRemaining}`);
  if (toMove.length === 0) {
    console.log("  Nothing to move.");
    return;
  }

  const problems: string[] = [];

  // --- Joker rows: renumber after Nov's existing jokers (per region) to avoid name collisions
  const renames = new Map<string, string>();
  const nextJokerNo = new Map<string, number>();
  for (const s of toMove.filter((x) => x.isJokerSubmission)) {
    const n =
      nextJokerNo.get(s.regionId) ??
      novExisting.filter((x) => x.isJokerSubmission && x.regionId === s.regionId).length + 1;
    nextJokerNo.set(s.regionId, n + 1);
    const newName = `🃏 Joker #${n}`;
    if (newName !== s.birdName) renames.set(s.id, newName);
  }
  for (const [id, name] of renames) {
    console.log(`  Joker rename: ${toMove.find((s) => s.id === id)!.birdName} -> ${name}`);
  }

  // --- Check: unique-key collisions
  const novKeys = new Set(novExisting.map((s) => `${s.regionId}|${s.birdName}`));
  const collisions = toMove.filter((s) =>
    novKeys.has(`${s.regionId}|${renames.get(s.id) ?? s.birdName}`)
  );
  if (collisions.length > 0) {
    problems.push(`collision with existing Nov rows: ${collisions.map((c) => c.birdName).join(", ")}`);
  }

  // --- Check: Nov cap
  const novAfter = novExisting.length + toMove.length;
  console.log(`  Nov count: ${novExisting.length} -> ${novAfter}  (cap ${ctx.cap}, threshold ${ctx.threshold})`);
  if (novAfter > ctx.cap) {
    const over = novAfter - ctx.cap;
    problems.push(`Nov would have ${novAfter} > cap ${ctx.cap}`);
    console.log(`  ✗ ${over} over the cap. Latest-created moved rows (candidates to drop):`);
    for (const s of toMove.slice(-over)) console.log(`      ${s.createdAt.toISOString()}  ${s.birdName}`);
  }

  // --- Plan joker fixes
  const jokers = await prisma.userJoker.findMany({ where: { userId, year: YEAR }, orderBy: { month: "asc" } });
  const used = new Map(jokers.map((j) => [j.month, j.usedJokers]));
  const status = await prisma.userChallengeStatus.findUnique({ where: { userId_year: { userId, year: YEAR } } });
  const elim = ctx.elimination.get(userId);
  const meetsThreshold = novAfter >= ctx.threshold;
  console.log(
    `  Nov elimination_check: ${elim?.action ?? "(no entry)"}` +
      `${elim ? ` with ${elim.submissions} birds` : ""}; now ${meetsThreshold ? "meets" : "BELOW"} threshold;` +
      ` currently eliminated: ${status?.isEliminated ? `yes (month ${status.eliminationMonth})` : "no"}`
  );

  let reinstate = false;
  let refundMonth: number | null = null;
  if (elim?.action === "eliminated") {
    if (!meetsThreshold) problems.push("was eliminated for Nov and still below threshold after the move");
    else if (status?.isEliminated && status.eliminationMonth === TO) reinstate = true;
  } else if (elim?.action === "joker_used" && meetsThreshold) {
    // Cron took 1 joker from the oldest month with >=1 free; refund the oldest month with used >= 1
    const rec = jokers.find((j) => j.month < TO && (used.get(j.month) ?? 0) >= 1);
    if (rec) {
      refundMonth = rec.month;
      used.set(rec.month, (used.get(rec.month) ?? 0) - 1);
    } else {
      problems.push("cron spent a joker for Nov but no earlier month has usedJokers >= 1 to refund");
    }
  }

  // Re-source usedJokers on the Nov record (after the refund, which may free capacity)
  const novUsed = used.get(TO) ?? 0;
  const transfers: { month: number; amount: number }[] = [];
  let shortfall = 0;
  if (novUsed > 0) {
    let need = novUsed;
    for (const j of jokers.filter((x) => x.month < TO)) {
      const free = j.totalJokers - (used.get(j.month) ?? 0);
      if (free <= 0 || need <= 0) continue;
      const take = Math.min(free, need);
      transfers.push({ month: j.month, amount: take });
      used.set(j.month, (used.get(j.month) ?? 0) + take);
      need -= take;
    }
    shortfall = need;
    used.set(TO, shortfall);
    console.log(
      `  Nov usedJokers ${fmt(novUsed)} -> re-source: ` +
        (transfers.map((t) => `${fmt(t.amount)} to month ${t.month}`).join(", ") || "none") +
        (shortfall > 0 ? `  ✗ SHORTFALL ${fmt(shortfall)}` : "")
    );
    if (shortfall > 0 && !ALLOW_SHORTFALL) {
      problems.push(`not enough free jokers before Nov (short ${fmt(shortfall)}); --allow-joker-shortfall to proceed`);
    }
  }
  if (reinstate) console.log("  -> will reinstate (clear Nov elimination)");
  if (refundMonth !== null) console.log(`  -> will refund the cron's Nov joker to month ${refundMonth}`);

  const totals = (list: typeof jokers) => {
    const prev = list.filter((j) => j.month < FROM);
    const t = prev.reduce((s, j) => s + j.totalJokers, 0);
    const u = prev.reduce((s, j) => s + j.usedJokers, 0);
    return `earned(before Dec) ${fmt(t)}, used ${fmt(u)}, available for Dec ${fmt(t - u)}`;
  };
  console.log(`  Jokers before: ${totals(jokers)}`);

  if (problems.length > 0) {
    console.log("  ✗ CHECKS FAILED:");
    for (const p of problems) console.log(`     - ${p}`);
    if (APPLY) console.log("  Skipped (no changes for this user).");
    return;
  }
  console.log("  ✓ checks passed");
  if (!APPLY) return;

  await prisma.$transaction(async (tx: Tx) => {
    // Two-phase rename (temp names first) so no intermediate name clashes
    for (const id of renames.keys()) {
      await tx.submission.update({ where: { id }, data: { birdName: `🃏 tmp-${id}` } });
    }
    const moved = await tx.submission.updateMany({
      where: { id: { in: toMove.map((s) => s.id) }, month: FROM },
      data: { month: TO },
    });
    if (moved.count !== toMove.length) throw new Error(`moved ${moved.count} of ${toMove.length}; rolled back`);
    for (const [id, name] of renames) {
      await tx.submission.update({ where: { id }, data: { birdName: name } });
    }

    for (const j of jokers) {
      const target = used.get(j.month) ?? 0;
      if (target !== j.usedJokers) {
        await tx.userJoker.update({ where: { id: j.id }, data: { usedJokers: target } });
      }
    }
    if (reinstate) {
      await tx.userChallengeStatus.update({
        where: { userId_year: { userId, year: YEAR } },
        data: { isEliminated: false, eliminatedAt: null, eliminationMonth: null },
      });
    }
  });

  await recalculateGroupJokers(prisma, userId, YEAR, TO);
  await recalculateGroupJokers(prisma, userId, YEAR, FROM);

  const after = await prisma.userJoker.findMany({ where: { userId, year: YEAR }, orderBy: { month: "asc" } });
  const [novCount, decCount] = await Promise.all([
    prisma.submission.count({ where: { userId, year: YEAR, month: TO } }),
    prisma.submission.count({ where: { userId, year: YEAR, month: FROM } }),
  ]);
  console.log(`  ✓ APPLIED. Nov rows ${novCount}, Dec rows ${decCount}`);
  console.log(`  Jokers after:  ${totals(after)}`);
  for (const j of after.filter((x) => x.month >= TO)) {
    console.log(
      `    month ${j.month}: group ${fmt(j.jokers)} + bonus ${fmt(j.bonusJokers)} = ${fmt(j.totalJokers)}, used ${fmt(j.usedJokers)}`
    );
  }
}

async function main() {
  if (FIND) return find();
  if (EMAILS.length === 0) {
    console.error("Usage: --find [--before=ISO] | --emails=a,b [--before=ISO] [--apply] [--allow-joker-shortfall]");
    process.exit(1);
  }
  if (BEFORE && isNaN(BEFORE.getTime())) {
    console.error(`Invalid --before: ${arg("before")}`);
    process.exit(1);
  }
  console.log(APPLY ? "=== APPLY MODE ===" : "=== DRY RUN (pass --apply to execute) ===");

  const settings = await getMonthlySettings(YEAR, TO);
  const days = getDaysInMonth(YEAR, TO);
  console.log(
    `Nov ${YEAR}: cap (maxBirdsPerPeriod) ${settings.maxBirdsPerPeriod}, days ${days}, ` +
      `elimination threshold ${settings.eliminationThreshold}`
  );
  if (settings.maxBirdsPerPeriod !== days) console.log("  ⚠ cap differs from days in month");

  const log = await prisma.processingLog.findFirst({
    where: { type: "elimination_check", year: YEAR, month: TO },
    orderBy: { processedAt: "desc" },
  });
  if (!log) console.log("⚠ No Nov elimination_check log found — elimination undo will be skipped");
  const elimination = new Map(
    ((log?.results as EliminationResult[] | null) ?? []).map((r) => [r.userId, r])
  );

  for (const email of EMAILS) {
    await processUser(email, {
      cap: Math.min(settings.maxBirdsPerPeriod, days),
      threshold: settings.eliminationThreshold,
      elimination,
    });
  }
  if (!APPLY) console.log("\nDry run: no database changes made.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
