import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { pushConfigured, sendPush } from "@/lib/push";
import { remindersDue } from "@/lib/rules/reminders";
import { kindAt, periodNoun } from "@/lib/challenge-time";
import { getCalendar, getPeriodRules } from "@/lib/settings";

/** Claim a reminder for a period (or a month, for check-ins); false if it already went out. */
async function claim(type: string, key: { year: number; period: number }) {
  const { count } = await db.cronRun.createMany({ data: [{ type, ...key }], skipDuplicates: true });
  return count === 1;
}

/** Daily at 09:00 SAST. Each reminder is sent at most once per period. */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!pushConfigured()) return NextResponse.json({ sent: 0, reason: "Push keys not set" });

  const { settings, kindOf } = await getCalendar();
  const due = remindersDue(new Date(), { deadlineDay: settings.checkInDeadlineDay, timeZone: settings.timezone, kinds: kindOf });
  const result: Record<string, number> = {};

  if (due.periodEnd && (await claim("remind-month-end", due.periodEnd))) {
    const kind = kindAt(kindOf, due.periodEnd.year);
    const { maxBirds } = await getPeriodRules(due.periodEnd, kind);
    const counts = await db.submission.groupBy({ by: ["userId"], where: due.periodEnd, _count: { _all: true } });
    const full = new Set(counts.filter((c) => c._count._all >= maxBirds).map((c) => c.userId));
    const players = await db.user.findMany({
      where: { pushSubscriptions: { some: {} }, NOT: { challengeStatus: { some: { year: due.periodEnd.year, isEliminated: true } } } },
      select: { id: true },
    });
    result.periodEnd = await sendPush(
      players.map((p) => p.id).filter((id) => !full.has(id)),
      { title: `3 days left this ${periodNoun(kind)}`, body: "Time to tick off a few more birds.", url: "/twitch" }
    );
  }

  if (due.checkIn && (await claim("remind-check-in", { year: due.checkIn.year, period: due.checkIn.month }))) {
    const players = await db.user.findMany({
      where: {
        pushSubscriptions: { some: {} },
        submissions: { some: due.checkIn },
        checkIns: { none: due.checkIn },
      },
      select: { id: true },
    });
    result.checkIn = await sendPush(players.map((p) => p.id), {
      title: "Check-in closes tomorrow",
      body: "Six quick questions for your bonus jokers.",
      url: "/check-in",
    });
  }

  return NextResponse.json({ due, sent: result });
}
