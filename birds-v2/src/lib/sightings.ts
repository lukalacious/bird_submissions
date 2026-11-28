import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/lib/db";
import type { ChallengeMonth } from "@/lib/challenge-time";
import { feedTag, leaderboardTag } from "@/lib/tags";
import type { Period } from "@/lib/period";
import { summariseSpecies, type SpeciesSummary } from "@/lib/species-summary";
import { groupOutings, type Outing } from "@/lib/outings";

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
      user: { select: { name: true, username: true, image: true } },
      bird: { select: { displayName: true } },
      region: { select: { label: true } },
      photo: { select: { url: true, status: true } },
    },
  });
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
      photoUrl: s.photo && s.photo.status !== "REJECTED" ? s.photo.url : null,
      at: s.createdAt.toISOString(),
    }))
  );
  // the oldest outing may be cut short by the query limit, so it's dropped when there are older rows
  const complete = subs.length === FEED_SIGHTINGS ? outings.slice(0, -1) : outings;
  return complete.slice(0, FEED_OUTINGS);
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
