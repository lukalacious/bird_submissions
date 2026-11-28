import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/lib/db";
import { openMonths, type ChallengeMonth } from "@/lib/challenge-time";
import { SETTINGS_TAG, getSettings } from "@/lib/settings";
import { goldenPhotoMonth } from "@/lib/rules/golden";
import { WORLD_REGION } from "@/lib/world-list";
import localNames from "@/lib/local-names.json";

/** Bird lists change only when an admin imports — cache for days. */
export const REFERENCE_TAG = "reference";

export interface ChecklistBird {
  id: string;
  speciesId: string;
  displayName: string;
  alphabeticalName: string;
  scientificName: string;
  group: string | null;
  /** local common names (South Africa, Netherlands, USA) that differ from the eBird name */
  aliases?: string[];
}

const LOCAL_NAMES: Record<string, string[]> = localNames;

/**
 * Cached for minutes, not days: a staging rebuild or the cutover import
 * replaces the regions (and adds World) without telling the app, and a stale
 * answer here decides which bird list Twitch shows. Bird lists themselves are
 * keyed by region id, so a new region is never served from an old entry.
 */
export async function getRegions() {
  "use cache";
  cacheTag(REFERENCE_TAG);
  cacheLife("minutes");
  return db.region.findMany({ select: { id: true, name: true, label: true }, orderBy: { label: "asc" } });
}

/** Names on the world list win; the old regional lists only name past seasons' birds. */
const byWorldFirst = <T extends { region: { name: string } }>(birds: T[]) =>
  [...birds].sort((a, b) => Number(b.region.name === WORLD_REGION.name) - Number(a.region.name === WORLD_REGION.name));

export async function getRegionBirds(regionId: string): Promise<ChecklistBird[]> {
  "use cache";
  cacheTag(REFERENCE_TAG);
  cacheLife("days");
  const birds = await db.bird.findMany({
    where: { regionId },
    orderBy: { alphabeticalName: "asc" },
    select: {
      id: true,
      speciesId: true,
      displayName: true,
      alphabeticalName: true,
      species: { select: { scientificName: true, group: { select: { name: true } } } },
    },
  });
  return birds.map((b) => ({
    id: b.id,
    speciesId: b.speciesId,
    displayName: b.displayName,
    alphabeticalName: b.alphabeticalName,
    scientificName: b.species.scientificName,
    group: b.species.group?.name ?? null,
    ...(LOCAL_NAMES[b.species.scientificName] ? { aliases: LOCAL_NAMES[b.species.scientificName] } : {}),
  }));
}

/** A month's golden birds, as species ids (any region). Photos are proof for these only. */
export async function getGoldenSpecies({ year, month }: ChallengeMonth): Promise<string[]> {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("days");
  const rows = await db.specialBird.findMany({ where: { year, month, kind: "GOLDEN" }, select: { speciesId: true } });
  return rows.map((r) => r.speciesId);
}

/**
 * The open month a golden-bird photo of this species would count for, or
 * null when photos aren't allowed (not golden / no golden birds set).
 */
export async function goldenPhotoMonthFor(speciesId: string | null) {
  const settings = await getSettings();
  const open = openMonths({ graceHours: settings.graceHours, timeZone: settings.timezone });
  const lists = await Promise.all(open.map((m) => getGoldenSpecies(m)));
  const byKey = new Map(open.map((m, i) => [`${m.year}-${m.month}`, new Set(lists[i])]));
  return goldenPhotoMonth(speciesId, open, (m) => byKey.get(`${m.year}-${m.month}`) ?? new Set());
}

export interface SeasonBird {
  id: string;
  speciesId: string | null;
  label: string;
  group: string | null;
  year: number;
  /** calendar month it was logged in */
  month: number;
  /** challenge period it counts for (month or week) */
  period: number;
  isLifer: boolean;
  photoUrl: string | null;
}

/**
 * Everything the checklist needs about one player's season in two queries.
 * Never cached across requests — it changes with every submission.
 */
export async function getPlayerSeason(userId: string, year: number) {
  const [subs, status] = await Promise.all([
    db.submission.findMany({
      where: { userId, year },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        speciesId: true,
        customName: true,
        year: true,
        month: true,
        period: true,
        isLifer: true,
        photo: { select: { url: true } },
        bird: { select: { displayName: true, species: { select: { group: { select: { name: true } } } } } },
      },
    }),
    db.userChallengeStatus.findUnique({ where: { userId_year: { userId, year } }, select: { isEliminated: true } }),
  ]);

  const birds: SeasonBird[] = subs.map((s) => ({
    id: s.id,
    speciesId: s.speciesId,
    label: s.bird?.displayName ?? s.customName ?? "Unknown bird",
    group: s.bird?.species.group?.name ?? null,
    year: s.year,
    month: s.month,
    period: s.period,
    isLifer: s.isLifer,
    photoUrl: s.photo?.url ?? null,
  }));
  return { birds, isEliminated: status?.isEliminated ?? false };
}

/**
 * Every species once, by its world-list name — for the admin's golden-bird
 * picker. Once the World list is loaded only its species are offered, so a
 * golden bird always matches what players twitch (an old regional-only name
 * never would). Before that, every species by its first regional name.
 */
export async function getAllSpecies() {
  "use cache";
  cacheTag(REFERENCE_TAG);
  cacheLife("days");
  const species = await db.species.findMany({
    select: {
      id: true,
      scientificName: true,
      birds: { select: { displayName: true, alphabeticalName: true, region: { select: { name: true } } }, orderBy: { displayName: "asc" } },
    },
  });
  const onWorld = (s: (typeof species)[number]) => s.birds.some((b) => b.region.name === WORLD_REGION.name);
  const hasWorld = species.some(onWorld);
  return species
    .filter((s) => s.birds.length > 0 && (!hasWorld || onWorld(s)))
    .map((s) => {
      const name = byWorldFirst(s.birds)[0];
      return { id: s.id, scientificName: s.scientificName, displayName: name.displayName, alphabeticalName: name.alphabeticalName };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export interface GoldenBirdStatus {
  speciesId: string;
  name: string;
  scientificName: string;
  /** not twitched this season / twitched but no photo / twitched with a photo */
  state: "unseen" | "seen" | "proven";
}

/** A month's golden birds and how far one player has got with each. */
export async function getGoldenBirdsFor(userId: string, month: ChallengeMonth): Promise<GoldenBirdStatus[]> {
  const ids = await getGoldenSpecies(month);
  if (ids.length === 0) return [];
  const [species, mine] = await Promise.all([
    db.species.findMany({
      where: { id: { in: ids } },
      select: { id: true, scientificName: true, birds: { select: { displayName: true, region: { select: { name: true } } }, orderBy: { displayName: "asc" } } },
    }),
    db.submission.findMany({
      where: { userId, year: month.year, speciesId: { in: ids } },
      select: { speciesId: true, photo: { select: { status: true } } },
    }),
  ]);
  const mineBy = new Map(mine.map((s) => [s.speciesId, s]));
  return species
    .map((sp) => {
      const sub = mineBy.get(sp.id);
      const proven = Boolean(sub?.photo && sub.photo.status !== "REJECTED");
      return {
        speciesId: sp.id,
        name: byWorldFirst(sp.birds)[0]?.displayName ?? sp.scientificName,
        scientificName: sp.scientificName,
        state: proven ? ("proven" as const) : sub ? ("seen" as const) : ("unseen" as const),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
