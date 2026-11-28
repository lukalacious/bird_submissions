import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/dal";
import { getSeason, getSettings, isSeasonKindLocked } from "@/lib/settings";
import { getChallengeMonth } from "@/lib/challenge-time";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold">Game settings</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-paper-sunk" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  await connection(); // whether the season has started depends on the clock
  await requireAdmin();
  const s = await getSettings();
  const currentYear = s.currentYear ?? getChallengeMonth().year;
  const [season, periodLocked] = await Promise.all([getSeason(currentYear), isSeasonKindLocked(currentYear)]);
  return (
    <SettingsForm
      // a different season is a different form: its mode and numbers must not carry over
      key={currentYear}
      values={{
        currentYear,
        periodKind: season.periodKind,
        periodLocked,
        maxBirdsPerPeriod: season.maxBirdsPerPeriod,
        eliminationThreshold: season.eliminationThreshold,
        graceHours: s.graceHours,
        checkInDeadlineDay: s.checkInDeadlineDay,
        poolFractionalJokers: s.poolFractionalJokers,
        maxEmptyPeriods: s.maxEmptyPeriods,
        rules: s.rules ?? null,
      }}
    />
  );
}
