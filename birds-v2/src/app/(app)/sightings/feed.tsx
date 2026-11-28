"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Avatar } from "@/components/avatar";
import { MediaImage } from "@/components/media-image";
import { TimeAgo } from "@/components/time-ago";
import { highlights, type Outing, type OutingBird } from "@/lib/outings";

export interface FeedOuting extends Outing {
  /** "Today", "Yesterday" or the date, in the club's time zone */
  day: string;
  /** set for older, regional twitches only */
  regionLabel: string | null;
}

const FILTERS = [
  { key: "all", label: "Everything", test: () => true, empty: "" },
  { key: "firsts", label: "Club firsts", test: (o: Outing) => o.clubFirsts > 0, empty: "No club firsts in the latest sightings." },
  { key: "lifers", label: "Lifers", test: (o: Outing) => o.lifers > 0, empty: "No lifers in the latest sightings." },
  { key: "photos", label: "Photos", test: (o: Outing) => o.birds.some((b) => b.photoUrl), empty: "No photos in the latest sightings." },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

/** how many birds a card names before "and N more" */
const NAMED = 3;

// ─── "New since your last visit" ────────────────────────────────────────────
// localStorage remembers the newest outing this phone has shown; the value it
// held when the app was opened is kept for the session, so the "new" marks
// don't vanish the moment the feed renders.
const SEEN_KEY = "sightings-seen";
const SINCE_KEY = "sightings-since";
const SINCE_EVENT = "sightings-since";

function subscribeSince(onChange: () => void) {
  window.addEventListener(SINCE_EVENT, onChange);
  return () => window.removeEventListener(SINCE_EVENT, onChange);
}
function readSince() {
  try {
    return sessionStorage.getItem(SINCE_KEY);
  } catch {
    return null;
  }
}

function useNewSince(newest: string | undefined) {
  const since = useSyncExternalStore(subscribeSince, readSince, () => null);
  useEffect(() => {
    if (!newest) return;
    try {
      if (sessionStorage.getItem(SINCE_KEY) === null) {
        // a first visit has nothing to compare with, so nothing is "new"
        sessionStorage.setItem(SINCE_KEY, localStorage.getItem(SEEN_KEY) ?? newest);
        window.dispatchEvent(new Event(SINCE_EVENT));
      }
      localStorage.setItem(SEEN_KEY, newest);
    } catch {
      // private mode: the feed just has no "new" marks
    }
  }, [newest]);
  return since;
}

/** Sightings → Latest: the club's outings as cards, newest first. */
export function FeedList({ outings, meId }: { outings: FeedOuting[]; meId: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const since = useNewSince(outings[0]?.at);
  const active = FILTERS.find((f) => f.key === filter)!;
  const shown = useMemo(() => outings.filter(active.test), [outings, active]);
  const isNew = (o: Outing) => since !== null && o.at > since && o.userId !== meId;
  const newCount = outings.filter(isNew).length;

  // one <section> per day, in feed order
  const days: { day: string; outings: FeedOuting[] }[] = [];
  for (const o of shown) {
    if (days.at(-1)?.day === o.day) days.at(-1)!.outings.push(o);
    else days.push({ day: o.day, outings: [o] });
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Show" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold ${
              filter === f.key ? "border-roller bg-roller-wash text-ink" : "border-rule text-ink-soft"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {newCount > 0 && filter === "all" && (
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-roller">
          <span aria-hidden className="size-2 rounded-full bg-roller" />
          {newCount} new since your last visit
        </p>
      )}

      {shown.length === 0 && <p className="text-ink-soft">{active.empty}</p>}

      {days.map(({ day, outings: list }) => (
        <section key={day} aria-label={day} className="space-y-3">
          <h2 className="font-sans text-sm font-semibold tracking-wide text-ink-soft uppercase">{day}</h2>
          <ul className="space-y-3">
            {list.map((o) => (
              <li key={o.id}>
                <OutingCard outing={o} mine={o.userId === meId} isNew={isNew(o)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Badge({ tone, children }: { tone: "lifer" | "first" | "golden"; children: React.ReactNode }) {
  const tones = {
    lifer: "bg-lilac-wash text-ink",
    first: "bg-roller-wash text-ink",
    golden: "bg-weaver text-[oklch(0.3_0.07_75)]",
  };
  return <span className={`rounded-full px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

function BirdBadges({ bird }: { bird: OutingBird }) {
  return (
    <>
      {bird.isGolden && <Badge tone="golden">Golden</Badge>}
      {bird.isClubFirst && <Badge tone="first">Club first</Badge>}
      {bird.isLifer && <Badge tone="lifer">Lifer</Badge>}
    </>
  );
}

function OutingCard({ outing: o, mine, isNew }: { outing: FeedOuting; mine: boolean; isNew: boolean }) {
  const ranked = highlights(o.birds);
  const photos = o.birds.filter((b) => b.photoUrl);
  const single = o.birds.length === 1;
  const named = ranked.slice(0, NAMED);
  const rest = o.birds.length - named.length;

  return (
    <article className="space-y-3 rounded-2xl border border-rule bg-paper-raised p-4">
      <header className="flex items-center gap-3">
        <Avatar name={o.playerName} image={o.playerImage} />
        <p className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold">
            {o.playerName}
            {mine && <span className="font-normal text-ink-soft"> (you)</span>}
          </span>
          <span className="block text-sm text-ink-soft first-letter:uppercase">
            {o.regionLabel && `${o.regionLabel}, `}
            <TimeAgo iso={o.at} />
          </span>
        </p>
        {isNew && <span className="rounded-full bg-roller px-2 py-0.5 text-sm font-semibold text-roller-ink">New</span>}
      </header>

      {single ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-display text-xl font-semibold">{o.birds[0].name}</span>
          <BirdBadges bird={o.birds[0]} />
        </p>
      ) : (
        <div className="space-y-2">
          <p>
            <span className="font-display text-xl font-semibold">{o.birds.length} birds</span>
            <span className="text-ink-soft">
              {o.clubFirsts > 0 && ` · ${o.clubFirsts} club ${o.clubFirsts === 1 ? "first" : "firsts"}`}
              {o.lifers > 0 && ` · ${o.lifers} ${o.lifers === 1 ? "lifer" : "lifers"}`}
            </span>
          </p>
          <ul className="space-y-1">
            {named.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{b.name}</span>
                <BirdBadges bird={b} />
              </li>
            ))}
          </ul>
          {rest > 0 && (
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-roller">
                <span className="group-open:hidden">and {rest} more</span>
                <span className="hidden text-ink group-open:inline">All {o.birds.length} birds</span>
              </summary>
              <ul className="columns-1 gap-x-6 pb-1 text-sm sm:columns-2">
                {o.birds.map((b) => (
                  <li key={b.id} className="break-inside-avoid py-0.5">
                    {b.name}
                    {b.isLifer && <span className="ml-1 text-lilac">lifer</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {photos.length > 0 && (
        <div className={`grid gap-2 ${photos.length > 1 ? "grid-cols-2" : ""}`}>
          {photos.slice(0, 4).map((b) => (
            <MediaImage
              key={b.id}
              src={b.photoUrl!}
              alt={`${o.playerName}'s ${b.name}`}
              width={b.photoWidth ?? 800}
              height={b.photoHeight ?? 600}
              sizes="(min-width: 768px) 36rem, 100vw"
              className={`w-full rounded-xl bg-paper-sunk object-cover ${photos.length > 1 ? "aspect-square" : "aspect-[4/3]"}`}
            />
          ))}
        </div>
      )}

    </article>
  );
}
