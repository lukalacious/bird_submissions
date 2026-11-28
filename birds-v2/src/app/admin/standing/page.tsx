import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/dal";
import { getChallengePeriod, kindAt, periodEnd, periodLabel, periodNoun, periodShortLabel, timeUntil } from "@/lib/challenge-time";
import { getCalendar, getPeriodRules } from "@/lib/settings";
import { getStandings } from "@/lib/standing";
import { eliminate, reinstate } from "../players/actions";
import { STANDING_LABEL } from "./describe";

export const metadata = { title: "Standing" };

/** Periods shown per player: a whole season of months, or the last 12 weeks. */
const SHOWN = 12;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const FILTERS = [
  { key: "all", label: "Everyone" },
  { key: "at-risk", label: "At risk" },
  { key: "covered", label: "Jokers cover it" },
  { key: "out", label: "Out" },
] as const;

export default function StandingPage({ searchParams }: PageProps<"/admin/standing">) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Standing</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-paper-sunk" />}>
        <Standing searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Standing({ searchParams }: Pick<PageProps<"/admin/standing">, "searchParams">) {
  await connection();
  await requireAdmin();
  const [{ show, done, error }, { settings, kindOf }] = await Promise.all([searchParams, getCalendar()]);
  const current = getChallengePeriod(new Date(), kindOf, settings.timezone);
  const kind = kindAt(kindOf, current.year);
  const noun = periodNoun(kind);
  const firstShown = Math.max(1, current.period - SHOWN + 1);
  const shownPeriods = Array.from({ length: current.period - firstShown + 1 }, (_, i) => firstShown + i);
  const [{ players, threshold }, users, periodRules] = await Promise.all([
    getStandings(current, kind),
    db.user.findMany({ select: { id: true, name: true, username: true, email: true } }),
    // each past period is shaded against its own target (February needed 28, a 3-day week 3)
    Promise.all(shownPeriods.map((period) => getPeriodRules({ year: current.year, period }, kind))),
  ]);
  const label = (period: number) => periodLabel({ year: current.year, period }, kind);
  const nameOf = new Map(users.map((u) => [u.id, u.username ?? u.name ?? u.email]));

  // people who have played this season, or were put out of it
  const active = players
    .filter((p) => p.periods.some((n) => n > 0) || p.standing.kind === "out")
    .sort((a, b) => (nameOf.get(a.userId) ?? "").localeCompare(nameOf.get(b.userId) ?? ""));
  const count = (kind: string) => active.filter((p) => p.standing.kind === kind).length;
  const filter = FILTERS.some((f) => f.key === show) ? (show as (typeof FILTERS)[number]["key"]) : "all";
  const shown = filter === "all" ? active : active.filter((p) => p.standing.kind === filter);
  const { days } = timeUntil(periodEnd(current, kind, settings.timezone));
  const cell = (n: number, period: number) =>
    n >= periodRules[period - firstShown].eliminationThreshold ? "bg-roller-wash" : n > 0 ? "bg-paper-sunk" : "border border-rule";

  return (
    <>
      <p className="max-w-prose text-ink-soft">
        What {noun}-end would do if {label(current.period)} closed on today&apos;s numbers. Players need {threshold}{" "}
        birds; each one missing costs a joker. {days} {days === 1 ? "day" : "days"} left
        {settings.graceHours > 0 && `, then ${settings.graceHours} hours to fix lists before the ${noun} closes`}.
      </p>

      {typeof done === "string" && (
        <p role="status" className="rounded-xl bg-roller-wash p-4 font-semibold">
          {done}
        </p>
      )}
      {typeof error === "string" && (
        <p role="alert" className="rounded-xl border-2 border-alarm p-4 font-semibold">
          Not done: {error}
        </p>
      )}

      <nav aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === "all" ? "/admin/standing" : `/admin/standing?show=${f.key}`}
            aria-current={filter === f.key ? "true" : undefined}
            className={`flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
              filter === f.key ? "border-roller bg-roller-wash text-ink" : "border-rule text-ink-soft"
            }`}
          >
            {f.label} ({f.key === "all" ? active.length : count(f.key)})
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <p className="text-ink-soft">Nobody here.</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((p) => {
            const name = nameOf.get(p.userId) ?? "Player";
            const state = p.standing.kind;
            return (
              <li key={p.userId} className={`space-y-3 rounded-2xl border bg-paper-raised p-4 ${state === "at-risk" ? "border-2 border-alarm" : "border-rule"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <Link href={`/admin/players/${p.userId}`} className="text-lg font-semibold underline underline-offset-4">
                    {name}
                  </Link>
                  <p>
                    <strong>{state === "exempt" ? `First ${noun}` : STANDING_LABEL[state]}</strong>
                    {p.standing.kind === "at-risk" && `: needs ${p.standing.birdsToSafety} more`}
                    {p.standing.kind === "covered" && `: ${p.standing.shortfall} short`}
                    {p.standing.kind === "out" && p.standing.eliminationPeriod && ` since ${label(p.standing.eliminationPeriod)}`}
                  </p>
                </div>
                <ol aria-label={`${name}'s birds by ${noun}`} className="grid grid-cols-6 gap-1 text-center text-sm sm:grid-cols-12">
                  {shownPeriods.map((period) => {
                    const n = p.periods[period - 1] ?? 0;
                    return (
                      <li key={period} className={`rounded-md py-1 ${cell(n, period)}`}>
                        <span aria-hidden className="block text-xs text-ink-soft">
                          {periodShortLabel({ year: current.year, period }, kind)}
                        </span>
                        <span className="sr-only">{label(period)}: </span>
                        <span className="font-semibold tabular-nums">{n}</span>
                      </li>
                    );
                  })}
                </ol>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-ink-soft">
                    {p.birdCount} of {threshold} in {label(current.period)} · {fmt(p.jokersLeft)} jokers ready
                  </p>
                  {state === "out" ? (
                    <form action={reinstate}>
                      <input type="hidden" name="userId" value={p.userId} />
                      <input type="hidden" name="back" value="standing" />
                      <button className="min-h-11 rounded-full border border-rule px-4 font-semibold">Reinstate</button>
                    </form>
                  ) : (
                    <details className="text-right">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-rule px-4 font-semibold">
                        Eliminate…
                      </summary>
                      <form action={eliminate} className="mt-2">
                        <input type="hidden" name="userId" value={p.userId} />
                        <input type="hidden" name="back" value="standing" />
                        <button className="min-h-11 rounded-full border-2 border-alarm px-4 font-semibold">Yes, {name} is out</button>
                      </form>
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
