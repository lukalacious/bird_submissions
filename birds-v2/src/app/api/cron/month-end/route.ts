import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { closePeriod, periodDueForClose } from "@/lib/month-end";

/**
 * Daily. Closes the last period (month or week) once its grace window has
 * passed: covers shortfalls with jokers or eliminates. Safe to run any number
 * of times. The path keeps its monthly-era name so the Vercel cron is unchanged.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const due = await periodDueForClose();
  if (!due) return NextResponse.json({ ran: false, reason: "No period due" });
  const summary = await closePeriod(due.period, due.kinds);
  return NextResponse.json({ ran: Boolean(summary), summary });
}
