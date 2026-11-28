import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/lib/db";
import type { ChallengeMonth } from "@/lib/challenge-time";
import { feedTag, leaderboardTag } from "@/lib/tags";
import type { Period } from "@/lib/period";
import { summariseSpecies, type SpeciesSummary } from "@/lib/species-summary";
import { groupOutings, type Outing } from "@/lib/outings";
import { buildGraph, type SpeciesGraph } from "@/lib/species-graph";

/**
 * Community reads. Same for every viewer, so they're cached server-side and
 * refreshed by the tags submitBirds/removeBird/attachPhoto update.
 */

export interface LeaderRow {
  userId: string;
  name: string;
  image: string | null;
  monthBirds: number;
  seasonBirds: number;
  isEliminated: boolean;
}

export async function getLeaderboard(month: ChallengeMonth): Promise<LeaderRow[]> {
  "use cache";
  cacheTag(leaderboardTag(month));
  cacheLife("minutes");

  const [monthCounts, seasonCounts, users, statuses] = await Promise.all([
    db.submission.groupBy({ by: ["userId"], where: month, _count: { _all: true } }),
    db.submission.groupBy({ by: ["userId"], where: { year: month.year }, _count: { _all: true } }),
    db.user.findMany({ select: { id: true, name: true, username: true, image: true } }),
    db.userChallengeStatus.findMany({ where: { year: month.year, isEliminated: true }, select: { userId: true } }),
  ]);
  const monthBy = new Map(monthCounts.map((c) => [c.userId, c._count._all]));
  const seasonBy = new Map(seasonCounts.map((c) => [c.userId, c._count._all]));
  const out = new Set(statuses.map((s) => s.userId));

  return users
    .filter((u) => seasonBy.has(u.id))
    .map((u) => ({
      userId: u.id,
      name: u.username ?? u.name ?? "Player",
      image: u.image,
      monthBirds: monthBy.get(u.id) ?? 0,
      seasonBirds: seasonBy.get(u.id) ?? 0,
      isEliminated: out.has(u.id),
    }))
    .sort((a, b) => Number(a.isEliminated) - Number(b.isEliminated) || b.monthBirds - a.monthBirds || b.seasonBirds - a.seasonBirds || a.name.localeCompare(b.name));
}

/** how many recent sightings the feed looks at, and how many outings it shows */
const FEED_SIGHTINGS = 400;
const FEED_OUTINGS = 40;

/** The latest outings: one entry per player per sitting, not one per bird. */
export async function getFeed(): Promise<Outing[]> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const subs = await db.submission.findMany({
    orderBy: { createdAt: "desc" },
    take: FEED_SIGHTINGS,
    select: {
      id: true,
      userId: true,
      year: true,
      month: true,
      createdAt: true,
      isLifer: true,
      customName: true,
      speciesId: true,
      user: { select: { name: true, username: true, image: true } },
      bird: { select: { displayName: true } },
      region: { select: { label: true } },
      photo: { select: { url: true, status: true, width: true, height: true } },
    },
  });

  // club firsts: the earliest sighting of each species in its season is the one that gets the badge
  const speciesIds = [...new Set(subs.map((s) => s.speciesId).filter((id): id is string => !!id))];
  const years = [...new Set(subs.map((s) => s.year))];
  const months = [...new Map(subs.map((s) => [`${s.year}-${s.month}`, { year: s.year, month: s.month }])).values()];
  const [firsts, golden] = await Promise.all([
    speciesIds.length
      ? db.submission.groupBy({
          by: ["speciesId", "year"],
          where: { speciesId: { in: speciesIds }, year: { in: years } },
          _min: { createdAt: true },
        })
      : [],
    months.length
      ? db.specialBird.findMany({ where: { kind: "GOLDEN", OR: months }, select: { year: true, month: true, speciesId: true } })
      : [],
  ]);
  const firstAt = new Map(firsts.map((f) => [`${f.year}|${f.speciesId}`, f._min.createdAt?.getTime()]));
  const goldenKeys = new Set(golden.map((g) => `${g.year}-${g.month}|${g.speciesId}`));
  // several players can add the same new species in one batch; only the first row wins
  const firstClaimed = new Set<string>();
  const isFirst = (s: (typeof subs)[number]) => {
    const key = `${s.year}|${s.speciesId}`;
    if (!s.speciesId || firstAt.get(key) !== s.createdAt.getTime() || firstClaimed.has(key)) return false;
    firstClaimed.add(key);
    return true;
  };
  const oldestFirst = [...subs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const clubFirstIds = new Set(oldestFirst.filter(isFirst).map((s) => s.id));

  const outings = groupOutings(
    subs.map((s) => ({
      id: s.id,
      userId: s.userId,
      playerName: s.user.username ?? s.user.name ?? "Player",
      playerImage: s.user.image,
      bird: s.bird?.displayName ?? s.customName ?? "Unknown bird",
      region: s.region.label,
      year: s.year,
      month: s.month,
      isLifer: s.isLifer,
      isClubFirst: clubFirstIds.has(s.id),
      isGolden: !!s.speciesId && goldenKeys.has(`${s.year}-${s.month}|${s.speciesId}`),
      photoUrl: s.photo && s.photo.status !== "REJECTED" ? s.photo.url : null,
      photoWidth: s.photo?.width,
      photoHeight: s.photo?.height,
      at: s.createdAt.toISOString(),
    }))
  );
  // the oldest outing may be cut short by the query limit, so it's dropped when there are older rows
  const complete = subs.length === FEED_SIGHTINGS ? outings.slice(0, -1) : outings;
  return complete.slice(0, FEED_OUTINGS);
}

export interface ClubPulse {
  /** in the last seven days */
  birds: number;
  players: number;
  clubFirsts: number;
  /** distinct species the club has this season */
  seasonSpecies: number;
}

/**
 * The club's last seven days in four numbers. `sinceIso` is rounded to the
 * hour by the caller, so the cache holds one entry an hour.
 */
export async function getClubPulse(year: number, sinceIso: string): Promise<ClubPulse> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");
  const since = new Date(sinceIso);

  const [week, firsts, season] = await Promise.all([
    db.submission.groupBy({ by: ["userId"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    db.submission.groupBy({ by: ["speciesId"], where: { year, speciesId: { not: null } }, _min: { createdAt: true } }),
    db.submission.groupBy({ by: ["customName"], where: { year, speciesId: null } }),
  ]);
  return {
    birds: week.reduce((sum, w) => sum + w._count._all, 0),
    players: week.length,
    clubFirsts: firsts.filter((f) => f._min.createdAt && f._min.createdAt >= since).length,
    seasonSpecies: firsts.length + season.length,
  };
}

export interface RecentSpecies {
  speciesId: string;
  name: string;
  /** who logged it in the window, most recent first */
  observers: { userId: string; name: string }[];
}

/** Species the club logged since `sinceIso` (rounded to the hour by the caller), most observers first. */
export async function getRecentSpecies(year: number, sinceIso: string): Promise<RecentSpecies[]> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const subs = await db.submission.findMany({
    where: { year, createdAt: { gte: new Date(sinceIso) }, speciesId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { speciesId: true, userId: true, user: { select: { name: true, username: true } }, bird: { select: { displayName: true } } },
  });
  const bySpecies = new Map<string, RecentSpecies>();
  for (const s of subs) {
    if (!s.speciesId || !s.bird) continue;
    let row = bySpecies.get(s.speciesId);
    if (!row) bySpecies.set(s.speciesId, (row = { speciesId: s.speciesId, name: s.bird.displayName, observers: [] }));
    if (!row.observers.some((o) => o.userId === s.userId)) {
      row.observers.push({ userId: s.userId, name: s.user.username ?? s.user.name ?? "Player" });
    }
  }
  return [...bySpecies.values()].sort((a, b) => b.observers.length - a.observers.length || a.name.localeCompare(b.name));
}

export interface GalleryPhoto {
  id: string;
  url: string;
  width: number | null;
  height: number | null;
  bird: string;
  scientificName: string | null;
  playerName: string;
  /** the month the photo counts for */
  year: number;
  month: number;
  reviewed: boolean;
}

export async function getGallery(): Promise<GalleryPhoto[]> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const photos = await db.photo.findMany({
    where: { status: { not: "REJECTED" } },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: {
      id: true,
      url: true,
      width: true,
      height: true,
      year: true,
      month: true,
      status: true,
      user: { select: { name: true, username: true } },
      submission: { select: { customName: true, bird: { select: { displayName: true, species: { select: { scientificName: true } } } } } },
    },
  });
  return photos.map((p) => ({
    id: p.id,
    url: p.url,
    width: p.width,
    height: p.height,
    bird: p.submission.bird?.displayName ?? p.submission.customName ?? "Unknown bird",
    scientificName: p.submission.bird?.species.scientificName ?? null,
    playerName: p.user.username ?? p.user.name ?? "Player",
    year: p.year,
    month: p.month,
    reviewed: p.status === "APPROVED",
  }));
}

/**
 * Regions with at least one sighting in a month or season. From 2027 everything
 * is on the World list, so the Species tab only offers a region filter for
 * periods that really span several regions (2026 and earlier).
 */
export async function getRegionsSeen(period: Period): Promise<string[]> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");
  const rows = await db.submission.groupBy({
    by: ["regionId"],
    where: { year: period.year, ...(period.kind === "month" ? { month: period.month } : {}) },
  });
  return rows.map((r) => r.regionId);
}

/** Every species the club has seen in a month or a season, optionally one region. */
export async function getSpeciesSeen(period: Period, regionId: string | null): Promise<SpeciesSummary> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const subs = await db.submission.findMany({
    where: {
      year: period.year,
      ...(period.kind === "month" ? { month: period.month } : {}),
      ...(regionId ? { regionId } : {}),
    },
    select: {
      userId: true,
      speciesId: true,
      customName: true,
      month: true,
      isLifer: true,
      createdAt: true,
      user: { select: { name: true, username: true } },
      bird: {
        select: { displayName: true, species: { select: { scientificName: true, group: { select: { name: true } } } } },
      },
    },
  });
  return summariseSpecies(
    subs.map((s) => ({
      userId: s.userId,
      playerName: s.user.username ?? s.user.name ?? "Player",
      speciesId: s.speciesId,
      name: s.bird?.displayName ?? s.customName ?? "Unknown bird",
      scientificName: s.bird?.species.scientificName ?? null,
      family: s.bird?.species.group?.name ?? null,
      month: s.month,
      isLifer: s.isLifer,
      at: s.createdAt.toISOString(),
    }))
  );
}

/** The same sightings as the Species list, as nodes that grow over the period (Species → Graph). */
export async function getSpeciesGraph(period: Period, regionId: string | null): Promise<SpeciesGraph> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const subs = await db.submission.findMany({
    where: {
      year: period.year,
      ...(period.kind === "month" ? { month: period.month } : {}),
      ...(regionId ? { regionId } : {}),
    },
    select: {
      userId: true,
      speciesId: true,
      customName: true,
      createdAt: true,
      user: { select: { name: true, username: true } },
      bird: { select: { displayName: true, species: { select: { group: { select: { name: true } } } } } },
    },
  });
  return buildGraph(
    subs.map((s) => ({
      userId: s.userId,
      playerName: s.user.username ?? s.user.name ?? "Player",
      speciesId: s.speciesId,
      name: s.bird?.displayName ?? s.customName ?? "Unknown bird",
      family: s.bird?.species.group?.name ?? null,
      at: s.createdAt.toISOString(),
    }))
  );
}

export interface ClubJokerRow {
  userId: string;
  name: string;
  isEliminated: boolean;
  earned: number;
  used: number;
  /** one entry per period (month or week) with jokers */
  periods: { period: number; fromFamilies: number; bonus: number; bonusLines: { rule: string; value: number }[]; used: number }[];
}

/** Everyone's joker balance for a season, richest first. */
export async function getClubJokers(year: number): Promise<ClubJokerRow[]> {
  "use cache";
  cacheTag(feedTag);
  cacheLife("minutes");

  const [rows, users, statuses] = await Promise.all([
    db.userJoker.findMany({ where: { year }, orderBy: { period: "asc" } }),
    db.user.findMany({ select: { id: true, name: true, username: true } }),
    db.userChallengeStatus.findMany({ where: { year, isEliminated: true }, select: { userId: true } }),
  ]);
  const out = new Set(statuses.map((s) => s.userId));
  const byUser = new Map<string, ClubJokerRow>();
  const nameOf = new Map(users.map((u) => [u.id, u.username ?? u.name ?? "Player"]));

  for (const r of rows) {
    if (r.totalJokers === 0 && r.usedJokers === 0) continue;
    if (!byUser.has(r.userId)) {
      byUser.set(r.userId, {
        userId: r.userId,
        name: nameOf.get(r.userId) ?? "Player",
        isEliminated: out.has(r.userId),
        earned: 0,
        used: 0,
        periods: [],
      });
    }
    const row = byUser.get(r.userId)!;
    row.earned += r.totalJokers;
    row.used += r.usedJokers;
    row.periods.push({
      period: r.period,
      fromFamilies: r.jokers,
      bonus: r.bonusJokers,
      bonusLines: Array.isArray(r.bonusBreakdown) ? (r.bonusBreakdown as ClubJokerRow["periods"][number]["bonusLines"]) : [],
      used: r.usedJokers,
    });
  }
  return [...byUser.values()].sort(
    (a, b) => Number(a.isEliminated) - Number(b.isEliminated) || b.earned - b.used - (a.earned - a.used) || a.name.localeCompare(b.name)
  );
}
