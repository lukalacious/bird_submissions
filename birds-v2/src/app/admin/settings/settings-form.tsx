"use client";

import { useActionState, useState } from "react";
import { saveSettings } from "./actions";

export interface SettingsValues {
  currentYear: number;
  periodKind: "MONTHLY" | "WEEKLY";
  /** the season has started: monthly/weekly is fixed */
  periodLocked: boolean;
  /** last day the choice can change, e.g. "Sun, 3 January" */
  locksOn: string;
  maxBirdsPerPeriod: number;
  eliminationThreshold: number;
  graceHours: number;
  checkInDeadlineDay: number;
  poolFractionalJokers: boolean;
  maxEmptyPeriods: number | null;
  rules: string | null;
}

const field = "block min-h-12 w-32 rounded-xl border border-rule bg-paper-raised px-4 tabular-nums";

function Num({ name, label, hint, value, min, max }: { name: string; label: string; hint?: string; value: number | ""; min: number; max: number }) {
  return (
    <label className="block space-y-1">
      <span className="block font-semibold">{label}</span>
      {hint && <span className="block text-sm text-ink-soft">{hint}</span>}
      <input type="number" name={name} defaultValue={value} min={min} max={max} className={field} />
    </label>
  );
}

const KINDS = [
  { value: "MONTHLY", label: "Monthly", hint: "A target per calendar month, as in 2026." },
  { value: "WEEKLY", label: "Weekly", hint: "Monday to Sunday. The first and last weeks are shorter and need one bird per day at 7 a week." },
] as const;

export function SettingsForm({ values }: { values: SettingsValues }) {
  const [state, action, pending] = useActionState(saveSettings, null);
  const [kind, setKind] = useState(values.periodKind);
  const noun = kind === "MONTHLY" ? "month" : "week";

  return (
    <form action={action} className="space-y-8">
      <fieldset className="space-y-6">
        <legend className="mb-4 text-xl font-semibold">Season</legend>
        <Num name="currentYear" label="Season year" hint="To set up another season, change the year and save. Its own settings then load here." value={values.currentYear} min={2026} max={2100} />

        <fieldset className="space-y-3">
          <legend className="font-semibold">Periods</legend>
          {values.periodLocked ? (
            <p className="max-w-prose text-ink-soft">
              {values.currentYear} is {values.periodKind === "MONTHLY" ? "monthly" : "weekly"}. The season&apos;s first week is over, so this
              can&apos;t change until next season.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {KINDS.map((k) => (
                <label
                  key={k.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${kind === k.value ? "border-roller bg-roller-wash" : "border-rule"}`}
                >
                  <input
                    type="radio"
                    name="periodKind"
                    value={k.value}
                    checked={kind === k.value}
                    onChange={() => setKind(k.value)}
                    className="mt-1 size-5"
                  />
                  <span>
                    <span className="block font-semibold">{k.label}</span>
                    <span className="block text-sm text-ink-soft">{k.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {!values.periodLocked && (
            <p className="max-w-prose text-sm text-ink-soft">
              Can be changed until the end of the season&apos;s first week ({values.locksOn}), then fixed for the season: birds, jokers and
              eliminations are all counted per period.
            </p>
          )}
        </fieldset>

        <div className="grid gap-6 sm:grid-cols-2">
          <Num
            name="maxBirdsPerPeriod"
            label={`Birds per ${noun}`}
            hint={kind === "MONTHLY" ? "Monthly overrides on the Months page." : "For a full week. Short weeks are pro-rated."}
            value={values.maxBirdsPerPeriod}
            min={1}
            max={31}
          />
          <Num name="eliminationThreshold" label={`Birds needed per ${noun} to stay in`} value={values.eliminationThreshold} min={0} max={31} />
        </div>
      </fieldset>

      <fieldset className="grid gap-6 sm:grid-cols-2">
        <legend className="mb-4 text-xl font-semibold">Deadlines</legend>
        <Num
          name="graceHours"
          label={`Grace after ${noun}-end (hours)`}
          hint={`Players can still fix last ${noun}'s list. 0 = none.${kind === "WEEKLY" ? " 24 suits weeks." : ""}`}
          value={values.graceHours}
          min={0}
          max={168}
        />
        <Num name="checkInDeadlineDay" label="Check-in closes on day" hint="Of the following month. The check-in is monthly either way." value={values.checkInDeadlineDay} min={1} max={28} />
      </fieldset>

      <fieldset className="space-y-6">
        <legend className="mb-4 text-xl font-semibold">Joker rules</legend>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="poolFractionalJokers" value="yes" defaultChecked={values.poolFractionalJokers} className="mt-1 size-5" />
          <span>
            <span className="block font-semibold">Half jokers from different {noun}s can be combined</span>
            <span className="block text-sm text-ink-soft">Off = v1 rule: only a {noun} holding a whole joker can pay.</span>
          </span>
        </label>
        <Num
          name="maxEmptyPeriods"
          label={`Empty ${noun}s in a row before elimination`}
          hint={`Even with jokers left. Leave blank for the v1 rule (jokers can cover empty ${noun}s forever).`}
          value={values.maxEmptyPeriods ?? ""}
          min={1}
          max={53}
        />
      </fieldset>

      <label className="block space-y-1">
        <span className="block text-xl font-semibold">Extra rules shown to players</span>
        <textarea name="rules" defaultValue={values.rules ?? ""} rows={8} maxLength={5000} className="block w-full rounded-xl border border-rule bg-paper-raised p-4" />
      </label>

      {state && (
        <p role={state.ok ? "status" : "alert"} className={state.ok ? "rounded-xl bg-roller-wash p-4" : "rounded-xl border border-alarm/40 p-4 text-alarm"}>
          {state.ok ? state.message : state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="min-h-12 rounded-full bg-roller px-6 font-semibold text-roller-ink disabled:opacity-60">
        {pending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
