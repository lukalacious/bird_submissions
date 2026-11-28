"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/dal";
import { isSeasonKindLocked } from "@/lib/challenge-time";
import { getSeason, getSettings, SETTINGS_TAG } from "@/lib/settings";
import type { ActionResult } from "@/app/(app)/twitch/actions";

const SettingsInput = z.object({
  currentYear: z.coerce.number().int().min(2026).max(2100),
  // absent when the season has started and the choice is shown locked
  periodKind: z.enum(["MONTHLY", "WEEKLY"]).optional(),
  maxBirdsPerPeriod: z.coerce.number().int().min(1).max(31),
  eliminationThreshold: z.coerce.number().int().min(0).max(31),
  graceHours: z.coerce.number().int().min(0).max(168),
  checkInDeadlineDay: z.coerce.number().int().min(1).max(28),
  // unchecked checkboxes are simply absent from the form data
  poolFractionalJokers: z.literal("yes").optional(),
  maxEmptyPeriods: z.union([z.literal(""), z.coerce.number().int().min(1).max(53)]),
  rules: z.string().max(5000).optional(),
});

/**
 * Saves the game settings and the current season's setup (monthly or weekly,
 * birds per period, birds needed).
 *
 * Changing the season year only switches seasons: the numbers on screen
 * belong to the season that was showing, so nothing else is saved until the
 * other season's own values have loaded. A season's period kind locks at the
 * end of its first week (see seasonKindLocksAt): every bird, joker and spend
 * is keyed by its period.
 */
export async function saveSettings(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const parsed = SettingsInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted values: " + parsed.error.issues.map((i) => i.path.join(".")).join(", ") };
  const s = parsed.data;
  if (s.eliminationThreshold > s.maxBirdsPerPeriod) {
    return { ok: false, error: "Birds needed to stay in can't be more than the birds allowed per period." };
  }

  const saved = await getSettings();
  if (saved.currentYear !== undefined && saved.currentYear !== s.currentYear) {
    await db.settings.update({ where: { id: "default" }, data: { currentYear: s.currentYear } });
    updateTag(SETTINGS_TAG);
    return { ok: true, message: `Now on the ${s.currentYear} season. Nothing else was changed: check its settings below, then save.` };
  }

  const season = await getSeason(s.currentYear);
  const kind = s.periodKind ?? season.periodKind;
  if (kind !== season.periodKind && isSeasonKindLocked(s.currentYear, new Date(), saved.timezone)) {
    return {
      ok: false,
      error: `The ${s.currentYear} season's first week is over, so it stays ${season.periodKind === "MONTHLY" ? "monthly" : "weekly"}. Change it for next season instead.`,
    };
  }

  const data = {
    currentYear: s.currentYear,
    graceHours: s.graceHours,
    checkInDeadlineDay: s.checkInDeadlineDay,
    poolFractionalJokers: s.poolFractionalJokers === "yes",
    maxEmptyPeriods: s.maxEmptyPeriods === "" ? null : s.maxEmptyPeriods,
    rules: s.rules || null,
  };
  const seasonData = { periodKind: kind, maxBirdsPerPeriod: s.maxBirdsPerPeriod, eliminationThreshold: s.eliminationThreshold };
  await db.$transaction([
    db.settings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data }),
    db.season.upsert({ where: { year: s.currentYear }, create: { year: s.currentYear, ...seasonData }, update: seasonData }),
  ]);
  updateTag(SETTINGS_TAG);
  return { ok: true, message: `Settings saved. ${s.currentYear} is ${kind === "MONTHLY" ? "monthly" : "weekly"}, ${s.maxBirdsPerPeriod} birds a ${kind === "MONTHLY" ? "month" : "week"}.` };
}
