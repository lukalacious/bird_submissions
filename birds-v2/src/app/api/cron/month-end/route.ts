import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { closePeriod, periodsDueForClose } from "@/lib/month-end";

/**
 * Daily. Closes every period (month or week) whose grace window has passed,
 * oldest first: covers shortfalls with jokers or eliminates. Safe to run any
 * number of times. The path keeps its monthly-era name so the Vercel cron is
 * unchanged.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { periods, kinds } = await periodsDueForClose();
  if (periods.length === 0) return NextResponse.json({ ran: false, reason: "No period due" });
  const summaries = [];
  for (const period of periods) summaries.push(await closePeriod(period, kinds));
  return NextResponse.json({ ran: summaries.some(Boolean), summaries });
}
