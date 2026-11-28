import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/dal";
import { getSeason, getSettings } from "@/lib/settings";
import { getChallengeMonth, seasonStarted } from "@/lib/challenge-time";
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
  const season = await getSeason(currentYear);
  return (
    <SettingsForm
      values={{
        currentYear,
        periodKind: season.periodKind,
        periodLocked: seasonStarted(currentYear, new Date(), s.timezone),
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
