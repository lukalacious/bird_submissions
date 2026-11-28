-- Seasons can run in weeks as well as months (see lib/challenge-time.ts).
-- Field renames in schema.prisma (UserJoker.period, JokerSpend.coversPeriod,
-- CronRun.period, ...) are @map'd to the existing columns: no data moves.

-- CreateEnum
CREATE TYPE "PeriodKind" AS ENUM ('MONTHLY', 'WEEKLY');

-- Every existing submission is from a monthly season: its period is its month
ALTER TABLE "Submission" ADD COLUMN "period" INTEGER;
UPDATE "Submission" SET "period" = "month";
ALTER TABLE "Submission" ALTER COLUMN "period" SET NOT NULL;

-- CreateTable
CREATE TABLE "Season" (
    "year" INTEGER NOT NULL,
    "periodKind" "PeriodKind" NOT NULL DEFAULT 'MONTHLY',
    "maxBirdsPerPeriod" INTEGER,
    "eliminationThreshold" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("year")
);

-- CreateIndex
CREATE INDEX "Submission_userId_year_period_idx" ON "Submission"("userId", "year", "period");
