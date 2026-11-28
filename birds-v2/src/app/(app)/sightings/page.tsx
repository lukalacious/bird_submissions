import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { PhotoWall } from "@/components/photo-wall";
import { SpeciesList } from "@/components/species-list";
import { Avatar } from "@/components/avatar";
import { requirePlayer } from "@/lib/dal";
import { db } from "@/lib/db";
import { getChallengeMonth, periodShortLabel } from "@/lib/challenge-time";
import { getRegions } from "@/lib/checklist";
import { neighbours, parsePeriod, periodParam, type Period } from "@/lib/period";
import { rivalryLine } from "@/lib/rivalry";
import { getClubJokers, getClubPulse, getFeed, getGallery, getLeaderboard, getRecentSpecies, getRegionsSeen, getSpeciesGraph, getSpeciesSeen } from "@/lib/sightings";
import { getSeasonKinds, getSettings } from "@/lib/settings";
import { WORLD_REGION } from "@/lib/world-list";
import { FeedList, type FeedOuting } from "./feed";
import { SpeciesGraphView } from "./species-graph";

export const metadata = { title: "Sightings" };

const TABS = [
  { key: "latest", label: "Latest" },
  { key: "species", label: "Species" },
  { key: "table", label: "Table" },
  { key: "photos", label: "Photos" },
  { key: "jokers", label: "Jokers" },
] as const;
type Tab = (typeof TABS)[number]["key"];
// links shared before the rename still land on the right tab
const ALIASES: Record<string, Tab> = { feed: "latest", leaderboard: "table" };

const MONTH = new Intl.DateTimeFormat("en-ZA", { month: "long", timeZone: "UTC" });
const monthName = (month: number) => MONTH.format(new Date(Date.UTC(2026, month - 1, 15)));
const periodLabel = (p: Period) => (p.kind === "season" ? `the ${p.year} season` : `${monthName(p.month)} ${p.year}`);
const jokers = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

type Search = Pick<PageProps<"/sightings">, "searchParams">;

function href(tab: Tab, params: { m?: string; region?: string; view?: string } = {}) {
  const q = new URLSearchParams();
  if (tab !== "latest") q.set("tab", tab);
  if (params.m) q.set("m", params.m);
  if (params.region) q.set("region", params.region);
  if (params.view) q.set("view", params.view);
  const qs = q.toString();
  return qs ? `/sightings?${qs}` : "/sightings";
}

export default function SightingsPage({ searchParams }: PageProps<"/sightings">) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Sightings</h1>
      <Suspense fallback={<TabsSkeleton />}>
        <SightingsTabs searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SightingsTabs({ searchParams }: Search) {
  const { tab: raw } = await searchParams;
  const key = typeof raw === "string" ? (ALIASES[raw] ?? raw) : "latest";
  const tab: Tab = TABS.some((t) => t.key === key) ? (key as Tab) : "latest";

  return (
    <>
      <nav aria-label="Sightings sections" className="grid grid-cols-5 gap-1 rounded-xl bg-paper-sunk p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={href(t.key)}
            aria-current={tab === t.key ? "page" : undefined}
            prefetch
            className={`flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold sm:text-base ${
              tab === t.key ? "bg-paper-raised text-ink shadow-sm" : "text-ink-soft"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {/* Only the open tab's data is fetched (v1 loaded all five every time) */}
      <Suspense key={tab} fallback={<ListSkeleton />}>
        {tab === "latest" && <Feed />}
        {tab === "species" && <Species searchParams={searchParams} />}
        {tab === "table" && <Leaderboard searchParams={searchParams} />}
        {tab === "photos" && <Gallery />}
        {tab === "jokers" && <ClubJokers searchParams={searchParams} />}
      </Suspense>
    </>
  );
}

/** "‹ October | November 2026 | ›" — steps through months or seasons, never into the future. */
function PeriodNav({ tab, period, current, region, view }: { tab: Tab; period: Period; current: { year: number; month: number }; region?: string; view?: string }) {
  const { prev, next } = neighbours(period, current);
  const arrow = "flex size-11 items-center justify-center rounded-full border border-rule";
  const label = (p: Period) => (p.kind === "season" ? `${p.year} season` : `${monthName(p.month)} ${p.year}`);
  return (
    <div className="flex items-center justify-between gap-2">
      {prev ? (
        <Link href={href(tab, { m: periodParam(prev), region, view })} aria-label={`Earlier: ${label(prev)}`} className={arrow}>
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
      ) : (
        <span className="size-11" />
      )}
      <h2 className="text-xl font-semibold">{label(period)}</h2>
      {next ? (
        <Link href={href(tab, { m: periodParam(next), region, view })} aria-label={`Later: ${label(next)}`} className={arrow}>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      ) : (
        <span className="size-11" />
      )}
    </div>
  );
}

function Chips({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "true" : undefined}
          className={`flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
            i.active ? "border-roller bg-roller-wash text-ink" : "border-rule text-ink-soft"
          }`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

async function currentMonth() {
  await connection(); // "now" decides the default month
  const settings = await getSettings();
  return getChallengeMonth(new Date(), settings.timezone);
}

async function Species({ searchParams }: Search) {
  await requirePlayer();
  const [{ m, region: regionRaw, view: viewRaw }, current, allRegions, settings] = await Promise.all([searchParams, currentMonth(), getRegions(), getSettings()]);
  const period = parsePeriod(m, current);
  // the graph is the same sightings as the list, drawn as dots that grow
  const view = viewRaw === "graph" ? "graph" : undefined;
  // only the regions this period actually has sightings in; one region (the
  // World list, from 2027) means no filter, and an old ?region= link is ignored
  const seen = new Set(await getRegionsSeen(period));
  const regions = allRegions.filter((r) => seen.has(r.id));
  const region = regions.length > 1 ? (regions.find((r) => r.name === regionRaw) ?? null) : null;
  const [summary, graph] = await Promise.all([
    getSpeciesSeen(period, region?.id ?? null),
    view === "graph" ? getSpeciesGraph(period, region?.id ?? null) : null,
  ]);
  const mParam = periodParam(period);
  const thisSeason: Period = { kind: "season", year: period.year };
  const thisMonth: Period =
    period.kind === "month" ? period : { kind: "month", year: period.year, month: period.year === current.year ? current.month : 12 };
  const keep = { region: region?.name, view };

  return (
    <div className="space-y-4">
      <PeriodNav tab="species" period={period} current={current} region={region?.name} view={view} />
      <Chips
        label="Month or season"
        items={[
          { href: href("species", { m: periodParam(thisMonth), ...keep }), label: "One month", active: period.kind === "month" },
          { href: href("species", { m: periodParam(thisSeason), ...keep }), label: "Whole season", active: period.kind === "season" },
        ]}
      />
      {regions.length > 1 && (
        <Chips
          label="Region"
          items={[
            { href: href("species", { m: mParam, view }), label: "All regions", active: !region },
            ...regions.map((r) => ({ href: href("species", { m: mParam, region: r.name, view }), label: r.label, active: region?.id === r.id })),
          ]}
        />
      )}
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Species", summary.rows.length],
          ["Sightings", summary.sightings],
          ["Players", summary.players],
        ].map(([label, n]) => (
          <div key={label} className="rounded-xl bg-paper-sunk px-2 py-3">
            <dd className="font-display text-2xl font-semibold tabular-nums">{n}</dd>
            <dt className="text-sm text-ink-soft">{label}</dt>
          </div>
        ))}
      </dl>
      <nav aria-label="List or graph" className="grid grid-cols-2 gap-1 rounded-xl bg-paper-sunk p-1">
        {(
          [
            ["List", undefined],
            ["Graph", "graph"],
          ] as const
        ).map(([label, v]) => (
          <Link
            key={label}
            href={href("species", { m: mParam, region: region?.name, view: v })}
            aria-current={view === v ? "true" : undefined}
            className={`flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold ${
              view === v ? "bg-paper-raised text-ink shadow-sm" : "text-ink-soft"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {graph ? (
        <SpeciesGraphView key={`${mParam}:${region?.id ?? "all"}`} graph={graph} timeZone={settings.timezone} periodLabel={periodLabel(period)} />
      ) : (
        <SpeciesList key={`${mParam}:${region?.id ?? "all"}`} rows={summary.rows} periodLabel={periodLabel(period)} />
      )}
    </div>
  );
}

async function ClubJokers({ searchParams }: Search) {
  const me = await requirePlayer();
  const [{ m }, current] = await Promise.all([searchParams, currentMonth()]);
  const season: Period = { kind: "season", year: parsePeriod(m, current).year };
  const [rows, kindOf] = await Promise.all([getClubJokers(season.year), getSeasonKinds()]);

  return (
    <div className="space-y-4">
      <PeriodNav tab="jokers" period={season} current={current} />
      {rows.length === 0 ? (
        <p className="text-ink-soft">No jokers earned yet. Three birds from one family in a month earns the first.</p>
      ) : (
        <ul className="divide-y divide-rule rounded-2xl border border-rule bg-paper-raised">
          {rows.map((r) => (
            <li key={r.userId} className={r.userId === me.id ? "bg-roller-wash" : ""}>
              <details>
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
                  <span className={`min-w-0 flex-1 ${r.isEliminated ? "text-ink-soft" : ""}`}>
                    <span className="block font-semibold">
                      {r.name}
                      {r.userId === me.id && <span className="sr-only"> (you)</span>}
                      {r.isEliminated && <span className="ml-2 text-sm font-normal">out</span>}
                    </span>
                    <span className="block text-sm text-ink-soft">
                      {jokers(r.earned)} earned, {jokers(r.used)} used
                    </span>
                  </span>
                  <span className="rounded-full bg-lilac-wash px-3 py-1 font-semibold text-ink tabular-nums">
                    {jokers(r.earned - r.used)}
                    <span className="sr-only"> left</span>
                  </span>
                </summary>
                <ul className="space-y-2 px-4 pb-3 text-sm">
                  {r.periods.map((mo) => (
                    <li key={mo.period}>
                      <span className="font-semibold">{periodShortLabel({ year: season.year, period: mo.period }, kindOf)}</span>{" "}
                      {jokers(mo.fromFamilies)} from families
                      {mo.bonus !== 0 && `, ${mo.bonus > 0 ? "+" : "−"}${jokers(Math.abs(mo.bonus))} bonus`}
                      {mo.used > 0 && `, ${jokers(mo.used)} used`}
                      {mo.bonusLines.length > 0 && (
                        <span className="block text-ink-soft">
                          {mo.bonusLines.map((l) => `${l.rule} ${l.value > 0 ? "+" : "−"}${jokers(Math.abs(l.value))}`).join(" · ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const DAY_KEY = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
const DAY_LABEL = (timeZone: string) => new Intl.DateTimeFormat("en-ZA", { timeZone, weekday: "long", day: "numeric", month: "long" });
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

async function Feed() {
  const me = await requirePlayer();
  await connection(); // "today" and "this week" are request-time
  const settings = await getSettings();
  const now = new Date();
  const current = getChallengeMonth(now, settings.timezone);
  // rounded to the hour, so the cached week numbers are shared by everyone for that hour
  const weekAgo = new Date(Math.floor((now.getTime() - WEEK) / HOUR) * HOUR).toISOString();

  const [outings, pulse, table, recent, mine, status] = await Promise.all([
    getFeed(),
    getClubPulse(current.year, weekAgo),
    getLeaderboard(current),
    getRecentSpecies(current.year, weekAgo),
    db.submission.findMany({ where: { userId: me.id, year: current.year, speciesId: { not: null } }, select: { speciesId: true } }),
    db.userChallengeStatus.findUnique({ where: { userId_year: { userId: me.id, year: current.year } }, select: { isEliminated: true } }),
  ]);

  const key = DAY_KEY(settings.timezone);
  const label = DAY_LABEL(settings.timezone);
  const today = key.format(now);
  const yesterday = key.format(new Date(now.getTime() - 24 * HOUR));
  const dayOf = (iso: string) => {
    const k = key.format(new Date(iso));
    return k === today ? "Today" : k === yesterday ? "Yesterday" : label.format(new Date(iso));
  };
  const feed: FeedOuting[] = outings.map((o) => ({
    ...o,
    day: dayOf(o.at),
    // everyone's on the World list from 2027; only older, regional twitches name a region
    regionLabel: o.region !== WORLD_REGION.label ? o.region : null,
  }));

  const have = new Set(mine.map((m) => m.speciesId));
  const wanted = status?.isEliminated
    ? []
    : recent.filter((r) => !have.has(r.speciesId) && r.observers.some((o) => o.userId !== me.id)).slice(0, 8);
  const nudge = rivalryLine(table, me.id, monthName(current.month));

  return (
    <div className="space-y-6">
      <section aria-labelledby="pulse-heading" className="space-y-3 rounded-2xl bg-paper-sunk p-4">
        <h2 id="pulse-heading" className="font-sans text-sm font-semibold tracking-wide text-ink-soft uppercase">
          The club, last 7 days
        </h2>
        <dl className="grid grid-cols-3 gap-2">
          {(
            [
              ["Birds logged", pulse.birds],
              ["Players out", pulse.players],
              ["Club firsts", pulse.clubFirsts],
            ] as const
          ).map(([term, n]) => (
            <div key={term}>
              <dd className="font-display text-3xl leading-none font-semibold tabular-nums">{n}</dd>
              <dt className="mt-1 text-sm text-ink-soft">{term}</dt>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ink-soft">
          {pulse.seasonSpecies} species between us in the {current.year} season.
        </p>
        {nudge && (
          <Link href={href("table")} className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-paper-raised px-4 py-2 font-semibold">
            <span>{nudge}</span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-roller" />
          </Link>
        )}
      </section>

      {wanted.length > 0 && (
        <section aria-labelledby="wanted-heading" className="space-y-2">
          <h2 id="wanted-heading" className="text-xl font-semibold">
            Seen this week, not on your list
          </h2>
          <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
            {wanted.map((w) => (
              <li key={w.speciesId} className="w-44 shrink-0 snap-start">
                <Link
                  href={`/twitch?q=${encodeURIComponent(w.name)}`}
                  className="flex h-full min-h-24 flex-col justify-between gap-2 rounded-2xl border border-rule bg-paper-raised p-3"
                >
                  <span className="leading-snug font-semibold">{w.name}</span>
                  <span className="text-sm text-ink-soft">
                    {w.observers[0].name.split(" ")[0]}
                    {w.observers.length > 1 && ` + ${w.observers.length - 1} more`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {feed.length === 0 ? (
        <p className="text-ink-soft">Nobody has twitched anything yet. Be first.</p>
      ) : (
        <FeedList outings={feed} meId={me.id} />
      )}
    </div>
  );
}

async function Leaderboard({ searchParams }: Search) {
  const me = await requirePlayer();
  const [{ m }, current] = await Promise.all([searchParams, currentMonth()]);
  const parsed = parsePeriod(m, current);
  const month = parsed.kind === "month" ? { year: parsed.year, month: parsed.month } : current;
  const rows = await getLeaderboard(month);
  const monthLabel = monthName(month.month);
  const best = Math.max(1, ...rows.map((r) => r.monthBirds));
  const medals = ["bg-weaver text-weaver-on", "bg-paper-sunk text-ink", "bg-paper-sunk text-ink"];

  return (
    <div className="space-y-4">
      <PeriodNav tab="table" period={{ kind: "month", ...month }} current={current} />
      {rows.length === 0 && <p className="text-ink-soft">Nobody has twitched anything this season yet.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">
            Standings for {monthLabel} {month.year}
          </caption>
          <thead className="text-sm text-ink-soft">
            <tr>
              <th scope="col" className="py-2 pr-2 font-semibold">#</th>
              <th scope="col" className="py-2 pr-2 font-semibold">Player</th>
              <th scope="col" className="py-2 pr-2 text-right font-semibold">{monthLabel}</th>
              <th scope="col" className="py-2 pr-2 text-right font-semibold">Season</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((r, i) => {
              const isMe = r.userId === me.id;
              return (
                <tr key={r.userId} className={isMe ? "bg-roller-wash" : r.isEliminated ? "text-ink-soft" : ""}>
                  <td className="w-11 py-2 pr-2 pl-2 tabular-nums">
                    {r.isEliminated ? (
                      ""
                    ) : i < 3 && r.monthBirds > 0 ? (
                      <span className={`flex size-7 items-center justify-center rounded-full text-sm font-semibold ${medals[i]}`}>{i + 1}</span>
                    ) : (
                      <span className="flex size-7 items-center justify-center">{i + 1}</span>
                    )}
                  </td>
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-2">
                      <Avatar name={r.name} image={r.image} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className={`block leading-tight ${isMe ? "font-semibold" : ""}`}>
                          {r.name}
                          {isMe && <span className="sr-only"> (you)</span>}
                          {r.isEliminated && <span className="ml-2 text-sm">out</span>}
                        </span>
                        {/* how close to the month's leader, at a glance */}
                        <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-paper-sunk">
                          <span
                            className={`block h-full rounded-full ${r.isEliminated ? "bg-rule" : "bg-roller"}`}
                            style={{ width: `${Math.round((r.monthBirds / best) * 100)}%` }}
                          />
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{r.monthBirds}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{r.seasonBirds}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Gallery() {
  await requirePlayer();
  const photos = await getGallery();
  if (photos.length === 0) {
    return (
      <p className="flex items-center gap-2 text-ink-soft">
        <Camera aria-hidden className="size-5" /> No photos yet. Add one from your list on Twitch.
      </p>
    );
  }
  return <PhotoWall photos={photos} />;
}

function TabsSkeleton() {
  return <div className="h-12 animate-pulse rounded-xl bg-paper-sunk" />;
}

function ListSkeleton() {
  return (
    <div className="animate-pulse space-y-2" aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-16 rounded-xl bg-paper-sunk" />
      ))}
    </div>
  );
}
