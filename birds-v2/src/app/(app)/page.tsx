import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Tally } from "@/components/tally";
import { InstallHint } from "@/components/install-hint";
import { requirePlayer } from "@/lib/dal";
import {
  bonusPeriodFor,
  checkInDeadline,
  getChallengeMonth,
  getChallengePeriod,
  kindAt,
  openCheckInMonth,
  periodEnd,
  periodLabel,
  periodNoun,
  timeUntil,
} from "@/lib/challenge-time";
import { db } from "@/lib/db";
import { getCalendar, getPeriodRules } from "@/lib/settings";
import { getPeriodSnapshot } from "@/lib/player";
import { getGoldenBirdsFor } from "@/lib/checklist";
import { PHOTO_PROOF_FROM_SEASON } from "@/lib/rules/check-in-bonus";
import type { Standing } from "@/lib/rules/standing";
import { getStandings } from "@/lib/standing";
import { getFeed } from "@/lib/sightings";
import { highlights } from "@/lib/outings";
import { Avatar } from "@/components/avatar";
import { TimeAgo } from "@/components/time-ago";
import { Check, Camera, ChevronRight, Circle } from "lucide-react";

export const metadata = { title: "Today" };

const MONTHS = new Intl.DateTimeFormat("en-ZA", { month: "long" });

function timeLeftLabel(end: Date) {
  const { days, hours, minutes } = timeUntil(end);
  if (days >= 2) return `${days} days left`;
  if (days === 1) return `1 day, ${hours} hours left`;
  if (hours >= 1) return `${hours} hours left`;
  return minutes > 0 ? `${minutes} minutes left` : "Closed";
}

function formatJokers(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

const birds = (n: number) => `${n} ${n === 1 ? "bird" : "birds"}`;

/** What period-end would do with today's numbers, in one sentence. */
function standingLine(s: Standing, threshold: number, periodName: string, noun: string, maxEmptyPeriods: number | null) {
  switch (s.kind) {
    case "safe":
      return { tone: "ok", text: `Safe for ${periodName}: you have the ${threshold} needed to stay in.` };
    case "covered":
      return {
        tone: "ok",
        text: `${birds(s.shortfall)} short of the ${threshold} needed to stay in. Your jokers cover that at ${noun}-end, one per missing bird.`,
      };
    case "at-risk":
      return {
        tone: "alarm",
        text:
          s.reason === "empty-periods"
            ? `${maxEmptyPeriods} ${noun}s in a row with no birds ends your season, jokers or not. Twitch ${birds(s.birdsToSafety)} to stay in.`
            : `${birds(s.shortfall)} short of the ${threshold} needed, and your jokers don't cover it. Twitch ${birds(s.birdsToSafety)} more to stay in.`,
      };
    case "exempt":
      return {
        tone: "ok",
        text: `Your first ${noun} doesn't count towards elimination. From next ${noun} you need the ${noun}ly target, or jokers for the gap.`,
      };
    case "out":
      return { tone: "soft", text: "You're out of this season's challenge. You can still follow everyone in Sightings." };
  }
}

export default function TodayPage() {
  return (
    <Suspense fallback={<TodaySkeleton />}>
      <Today />
    </Suspense>
  );
}

async function Today() {
  await connection(); // the current period depends on the clock
  const user = await requirePlayer();
  const { settings, kindOf } = await getCalendar();
  const now = new Date();
  // golden birds and check-ins are monthly; the tally, target and jokers run on the period
  const current = getChallengeMonth(now, settings.timezone);
  const period = getChallengePeriod(now, kindOf, settings.timezone);
  const kind = kindAt(kindOf, period.year);
  const noun = periodNoun(kind);
  const checkInMonth = openCheckInMonth({ deadlineDay: settings.checkInDeadlineDay, timeZone: settings.timezone });
  const checkInKey = checkInMonth && { userId_year_month: { userId: user.id, ...checkInMonth } };
  const bonusKey = checkInMonth && { userId_year_period: { userId: user.id, ...bonusPeriodFor(checkInMonth, kindOf) } };
  const [rules, snapshot, standings, golden, checkIn, checkInJokers, feed] = await Promise.all([
    getPeriodRules(period, kind),
    getPeriodSnapshot(user.id, period),
    getStandings(period, kind, user.id),
    getGoldenBirdsFor(user.id, current),
    checkInKey ? db.monthlyCheckIn.findUnique({ where: checkInKey, select: { id: true } }) : null,
    bonusKey ? db.userJoker.findUnique({ where: bonusKey, select: { bonusJokers: true } }) : null,
    getFeed(),
  ]);
  // what clubmates have been up to: the way into Sightings
  const clubLatest = feed.filter((o) => o.userId !== user.id).slice(0, 3);
  const checkInDone = Boolean(checkIn);
  const monthName = MONTHS.format(new Date(Date.UTC(current.year, current.month - 1, 15)));
  const periodName = periodLabel(period, kind);
  const remaining = Math.max(0, rules.maxBirds - snapshot.birdCount);
  const standing = standings.players[0].standing;
  const line = standingLine(standing, standings.threshold, kind === "MONTHLY" ? monthName : "this week", noun, settings.maxEmptyPeriods);
  const photoProof = current.year >= PHOTO_PROOF_FROM_SEASON;

  return (
    <div className="space-y-10">
      <header>
        <p className="text-ink-soft">{timeLeftLabel(periodEnd(period, kind, settings.timezone))}</p>
        <h1 className="text-3xl font-semibold">{periodName}</h1>
      </header>

      <InstallHint />

      <section aria-labelledby="tally-heading" className="space-y-4">
        <h2 id="tally-heading" className="sr-only">
          This {noun}
        </h2>
        <Tally count={snapshot.birdCount} cap={rules.maxBirds} />
        <p className="text-lg">
          <span className="font-display text-2xl font-semibold">{snapshot.birdCount}</span>
          <span className="text-ink-soft"> of {rules.maxBirds} birds</span>
        </p>
        {remaining > 0 && standing.kind !== "out" && <p className="-mt-3 text-ink-soft">{remaining} to go before {noun}-end</p>}
        <p
          className={`max-w-prose rounded-xl px-4 py-3 ${
            line.tone === "alarm" ? "border-2 border-alarm font-semibold" : line.tone === "ok" ? "bg-paper-sunk" : "bg-paper-sunk text-ink-soft"
          }`}
        >
          {line.text}
        </p>
        {standing.kind === "out" ? null : snapshot.birdCount === 0 ? (
          <Link
            href="/twitch"
            className="inline-flex min-h-12 items-center rounded-full bg-roller px-6 font-semibold text-roller-ink"
          >
            Twitch your first bird of {kind === "MONTHLY" ? monthName : "the week"}
          </Link>
        ) : (
          remaining > 0 && (
            <Link
              href="/twitch"
              className="inline-flex min-h-12 items-center rounded-full bg-roller px-6 font-semibold text-roller-ink"
            >
              Twitch a bird
            </Link>
          )
        )}
      </section>

      {golden.length > 0 && (
        <section aria-labelledby="golden-heading" className="space-y-3 rounded-2xl border border-rule bg-paper-raised p-5">
          <h2 id="golden-heading" className="text-xl font-semibold">
            {monthName}&apos;s golden birds
          </h2>
          <p className="text-ink-soft">
            {photoProof
              ? "Each one you prove with a photo is a bonus joker, up to 5. Add the photo from your list on Twitch."
              : "Each one you see is a bonus joker, up to 5. Count them on your check-in."}
          </p>
          <ul className="space-y-2">
            {golden.map((g) => (
              <li key={g.speciesId} className="flex items-center gap-3">
                {g.state === "proven" || (g.state === "seen" && !photoProof) ? (
                  <Check aria-hidden className="size-5 shrink-0 text-roller" strokeWidth={3} />
                ) : g.state === "seen" ? (
                  <Camera aria-hidden className="size-5 shrink-0 text-ink-soft" />
                ) : (
                  <Circle aria-hidden className="size-5 shrink-0 text-rule" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{g.name}</span>
                  <i className="block truncate text-sm text-ink-soft">{g.scientificName}</i>
                </span>
                <span className="text-sm text-ink-soft">
                  {g.state === "unseen" ? "Not yet" : g.state === "proven" ? "Proven" : photoProof ? "Seen, needs a photo" : "Seen"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {clubLatest.length > 0 && (
        <section aria-labelledby="club-heading" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="club-heading" className="text-xl font-semibold">
              From the club
            </h2>
            <Link href="/sightings" className="flex min-h-11 items-center gap-1 font-semibold text-roller">
              All sightings <ChevronRight aria-hidden className="size-5" />
            </Link>
          </div>
          <ul className="divide-y divide-rule rounded-2xl border border-rule bg-paper-raised">
            {clubLatest.map((o) => {
              const top = highlights(o.birds)[0];
              return (
                <li key={o.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={o.playerName} image={o.playerImage} />
                  <p className="min-w-0 flex-1 leading-snug">
                    <span className="font-semibold">{o.playerName.split(" ")[0]}</span>{" "}
                    {o.birds.length === 1 ? (
                      <>twitched {top.name}</>
                    ) : (
                      <>
                        twitched {o.birds.length} birds, {top.name} among them
                      </>
                    )}
                    <span className="block text-sm text-ink-soft first-letter:uppercase">
                      {top.isGolden ? "Golden bird · " : top.isClubFirst ? "Club first · " : top.isLifer ? "Lifer · " : ""}
                      <TimeAgo iso={o.at} />
                    </span>
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {checkInMonth && (
        <section aria-labelledby="checkin-heading" className="space-y-2 rounded-2xl border border-rule bg-paper-raised p-5">
          <h2 id="checkin-heading" className="text-xl font-semibold">
            {MONTHS.format(new Date(Date.UTC(checkInMonth.year, checkInMonth.month - 1, 15)))} check-in
          </h2>
          <p className="text-ink-soft">
            {checkInDone
              ? `Done: ${formatJokers(checkInJokers?.bonusJokers ?? 0)} bonus jokers. You can still change it.`
              : "Four quick questions for your bonus jokers. This replaces the Google Form."}{" "}
            Closes in {timeLeftLabel(checkInDeadline(checkInMonth, settings.checkInDeadlineDay, settings.timezone)).replace(" left", "")}.
          </p>
          <Link
            href="/check-in"
            className={`inline-flex min-h-12 items-center rounded-full px-6 font-semibold ${
              checkInDone ? "border border-rule" : "bg-roller text-roller-ink"
            }`}
          >
            {checkInDone ? "Review my check-in" : "Do my check-in"}
          </Link>
        </section>
      )}

      <section aria-labelledby="jokers-heading" className="rounded-2xl bg-lilac-wash p-5">
        <h2 id="jokers-heading" className="text-xl font-semibold">
          Jokers
        </h2>
        <p className="mt-1">
          <span className="font-display text-2xl font-semibold text-lilac">{formatJokers(snapshot.spendable)}</span>{" "}
          ready to use
        </p>
        {snapshot.earningThisPeriod > 0 && (
          <p className="text-ink-soft">
            +{formatJokers(snapshot.earningThisPeriod)} earned {kind === "MONTHLY" ? `in ${monthName}` : "this week"}, usable from next {noun}
          </p>
        )}
      </section>

      <Link href="/rules" className="inline-flex min-h-12 items-center font-semibold text-roller underline underline-offset-4">
        How the game works
      </Link>
    </div>
  );
}

function TodaySkeleton() {
  return (
    <div className="animate-pulse space-y-10" aria-busy="true" aria-label="Loading today">
      <div className="space-y-2">
        <div className="h-5 w-28 rounded bg-paper-sunk" />
        <div className="h-10 w-48 rounded bg-paper-sunk" />
      </div>
      <div className="h-10 max-w-md rounded bg-paper-sunk" />
      <div className="h-28 rounded-2xl bg-paper-sunk" />
    </div>
  );
}
