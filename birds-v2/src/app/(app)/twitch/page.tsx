import { Suspense } from "react";
import { connection } from "next/server";
import { requirePlayer } from "@/lib/dal";
import { getChallengeMonth, kindAt, openMonths, openPeriods, periodEnd, periodLabel, periodNoun } from "@/lib/challenge-time";
import { getGoldenSpecies, getPlayerSeason, getRegionBirds, getRegions } from "@/lib/checklist";
import { getCalendar, getPeriodRules } from "@/lib/settings";
import { canTwitchWhileEliminated } from "@/lib/site";
import { WORLD_REGION } from "@/lib/world-list";
import { Checklist, type OpenPeriod } from "./checklist";

export const metadata = { title: "Twitch" };

const DEADLINE = new Intl.DateTimeFormat("en-ZA", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

export default function TwitchPage({ searchParams }: PageProps<"/twitch">) {
  return (
    <Suspense fallback={<ChecklistSkeleton />}>
      <TwitchData searchParams={searchParams} />
    </Suspense>
  );
}

async function TwitchData({ searchParams }: Pick<PageProps<"/twitch">, "searchParams">) {
  await connection();
  const user = await requirePlayer();
  const { settings, kindOf } = await getCalendar();
  const now = new Date();
  // birds go into periods (months or weeks); golden birds stay monthly
  const periods = openPeriods({ kind: kindOf, now, graceHours: settings.graceHours, timeZone: settings.timezone });
  const goldenMonths = openMonths({ now, graceHours: settings.graceHours, timeZone: settings.timezone });
  const current = periods[0];

  // One bird list for everyone: the eBird world list. There is no regional
  // fallback: showing an old regional list here looks like a short world list.
  const [{ q }, regions] = await Promise.all([searchParams, getRegions()]);
  const region = regions.find((r) => r.name === WORLD_REGION.name);
  if (!region) {
    return (
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold">Twitch</h1>
        <p role="alert" className="max-w-prose rounded-xl border-2 border-alarm p-4">
          The world bird list hasn&apos;t been loaded into this site yet, so there is nothing to twitch from. An admin needs to run the
          bird import. Try again in a few minutes.
        </p>
      </div>
    );
  }

  const [birds, goldenLists, season, ...rules] = await Promise.all([
    getRegionBirds(region.id),
    Promise.all(goldenMonths.map((m) => getGoldenSpecies(m))),
    getPlayerSeason(user.id, current.year),
    ...periods.map((p) => getPeriodRules(p, kindAt(kindOf, p.year))),
  ]);

  // During the grace window the last period may belong to last season
  const lastSeason = periods.find((p) => p.year !== current.year);
  const previousSeason = lastSeason ? (await getPlayerSeason(user.id, lastSeason.year)).birds : [];

  const open: OpenPeriod[] = periods.map((p, i) => {
    const kind = kindAt(kindOf, p.year);
    return {
      key: i === 0 ? "current" : i === 1 ? "previous" : `${p.year}-${p.period}`,
      year: p.year,
      period: p.period,
      noun: periodNoun(kind),
      label: periodLabel(p, kind),
      cap: rules[i].maxBirds,
      closesLabel: i >= 1 ? DEADLINE.format(new Date(periodEnd(p, kind, settings.timezone).getTime() + settings.graceHours * 3_600_000)) : null,
    };
  });
  // the golden badge is this calendar month's list
  const thisMonth = getChallengeMonth(now, settings.timezone);
  const goldenNow = goldenLists[goldenMonths.findIndex((m) => m.year === thisMonth.year && m.month === thisMonth.month)] ?? [];

  return (
    <Checklist
      // a bird tapped in Sightings arrives as ?q=<name>, ready to add
      initialQuery={typeof q === "string" ? q.slice(0, 80) : ""}
      userId={user.id}
      regionId={region.id}
      regionLabel={region.label}
      birds={birds}
      golden={goldenNow}
      photoSpecies={[...new Set(goldenLists.flat())]}
      season={[...season.birds, ...previousSeason]}
      months={open}
      photoMonth={thisMonth}
      isEliminated={season.isEliminated && !canTwitchWhileEliminated(user.role)}
      testingWhileOut={season.isEliminated && canTwitchWhileEliminated(user.role)}
    />
  );
}

function ChecklistSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading your checklist">
      <div className="h-10 w-40 rounded bg-paper-sunk" />
      <div className="h-14 rounded-xl bg-paper-sunk" />
      <div className="space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-14 rounded-xl bg-paper-sunk" />
        ))}
      </div>
    </div>
  );
}
