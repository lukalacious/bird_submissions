# Development Learnings Log

A running log of lessons learned while building the Twitch bird-watching app. These are real issues encountered and their solutions.

---

## How to Use This File

When you encounter a problem and solve it, add an entry:

```markdown
### [Date] - Brief Title

**Problem:** What went wrong
**Root Cause:** Why it happened
**Solution:** How you fixed it
**Prevention:** How to avoid it in future
```

---

## 2026

### February 27, 2026 - Duplicate Vercel Projects Causing Failed Deployments

**Problem:** Commit `1a894f5` showed a red X — deployment failed. But the app was actually deploying fine on the real project.

**Root Cause:**
- Three separate Vercel projects were linked to the same `lukalacious/bird_submissions` repo:
  1. `bird-submissions` — the original production project (connected to repo, has domain)
  2. `birds` — accidental duplicate created from repo root via `vercel` CLI (`.vercel/project.json` at repo root)
  3. `birds-app` — old leftover created by running `vercel` CLI from `birds-app/` subdirectory (later disconnected)
- Both `bird-submissions` and `birds` were connected to the repo, so every push triggered **two deployments**
- The duplicate project didn't have correct root directory / env vars, causing one to always fail
- Running `vercel` CLI from different directories silently creates new projects — `.vercel/project.json` is local-only (gitignored) so this goes unnoticed

**Solution:**
1. Deleted `birds` and `birds-app` projects from Vercel dashboard
2. Removed stale local `.vercel/` directories (repo root and `birds-app/`) that pointed to deleted projects
3. Kept `bird-submissions` as the single production project

**Prevention:**
- Only ONE Vercel project per repo — check the Vercel dashboard before running `vercel` CLI
- If you run `vercel` from a new directory, it creates a new project — always verify on the dashboard
- When you see dual deployment statuses on GitHub commits, check for duplicate Vercel projects immediately
- The `.vercel/project.json` files are gitignored and local-only — they don't warn you about duplicates

---

### February 27, 2026 - Prisma Migrate P3009: Failed Migration Blocking Deploys

**Problem:** Vercel deploy failed with `Error: P3009 — migrate found failed migrations in the target database`. Build exited after 15 seconds.

**Root Cause:**
- The `results` column had already been added to `ProcessingLog` via `prisma db push` during development
- When `prisma migrate deploy` ran in the Vercel build, the migration tried `ALTER TABLE "ProcessingLog" ADD COLUMN "results" JSONB` — but the column already existed (error code `42701`)
- Prisma recorded the migration as "failed" in `_prisma_migrations` table (`finished_at = NULL, applied_steps_count = 0`)
- All subsequent deploys refused to run because of the stuck failed migration

**Solution:**
1. Verified the column already existed with correct type (`JSONB`) via `information_schema.columns`
2. Marked the migration as applied in production:
   ```sql
   UPDATE _prisma_migrations
   SET finished_at = NOW(), applied_steps_count = 1, logs = NULL
   WHERE migration_name = '20260227000000_add_results_to_processing_log';
   ```
3. Redeployed — build succeeded

**Prevention:**
- Don't mix `prisma db push` (for dev prototyping) with `prisma migrate deploy` (for production) on the same database
- If you used `db push` to add a column during dev, make sure the migration file doesn't try to add it again on production
- If a migration fails with P3009: check `_prisma_migrations` table, verify the actual DB state, then either roll back or mark as applied
- Consider running `prisma migrate diff` to check for schema drift before deploying

---

### February 27, 2026 - Vercel Cron Route Handler Broken by "use server" Directive

**Problem:** Monthly elimination cron job (`/api/cron/elimination-check`) never fired. No users were eliminated after January despite the cron schedule being configured in `vercel.json`.

**Root Cause:**
- The route handler file had `"use server";` as its first line
- `"use server"` is a Next.js directive for **Server Actions only** — it tells the compiler to treat exported functions as RPC-callable from the client
- Route handlers (`export async function GET/POST` in `route.ts`) are already server-only by convention
- The directive confused Next.js module bundling, preventing the route from being registered — resulting in 404 for the endpoint

**Solution:**
1. Removed `"use server";` from `src/app/api/cron/elimination-check/route.ts`
2. Set `CRON_SECRET` env var in Vercel (Production only)
3. Manually triggered the endpoint via curl to backfill January's elimination check

**Prevention:**
- Never use `"use server"` on route handlers (`route.ts`) — only on Server Action files
- `"use server"` → Server Actions (functions called via RPC from client)
- `"use client"` → Client Components
- Route handlers → neither directive needed (server-only by default)

**Additional Notes:**
- Vercel production URL is `bird-submissions.vercel.app` (not `birds-app.vercel.app`)
- Vercel Crons only run in Production — `CRON_SECRET` only needed in Production env
- January backfill result: 20 safe (31/31), 1 eliminated (Charles Roberts, 1/31), 1 skipped (Ronald du Toit, join month)

---

### February 26, 2026 - DD/MM/YYYY Timestamp Parsing in Google Forms

**Problem:** All January 2026 bonus jokers were 0 in the database. The admin panel form processing matched zero users — every row was silently skipped.

**Root Cause:**
- The Google Form is configured with South African locale, producing timestamps like `26/01/2026 10:30:00` (DD/MM/YYYY)
- `new Date("26/01/2026 10:30:00")` returns `Invalid Date` in V8 because it expects MM/DD/YYYY
- Dates where DD ≤ 12 (e.g. `01/02/2026`) would silently parse as the wrong month — even worse than failing
- Additionally, the Form's "Email" column contained names instead of email addresses, causing email matching to fail

**Solution:**
1. Added `parseTimestamp()` helper in `src/lib/google-sheets.ts` that regex-matches `DD/MM/YYYY HH:mm:ss` and constructs Date via `new Date(year, month-1, day, ...)`, with fallback to native parsing
2. Created `scripts/data/overrides.json` for 3 unmatched users whose names couldn't be auto-resolved
3. Ran `scripts/backfill-form-emails.ts` to replace names with emails in the Google Sheet
4. Reprocessed January via `/admin/form-jokers`

**Prevention:**
- Never rely on `new Date(string)` for locale-dependent formats — always parse explicitly
- When integrating Google Forms, check the locale setting and test with actual form data
- The `parseTimestamp()` helper now handles both DD/MM/YYYY and fallback formats

---

### January 28, 2026 - Schema Drift Between Dev and Production

**Problem:** Community page worked locally but crashed in production with "column does not exist" error.

**Root Cause:**
- Added `isJokerSubmission` column to Prisma schema
- Ran `prisma db push` which only updated the **dev** Neon branch
- Deployed code to Vercel which uses **production** Neon branch
- Production database didn't have the new column

**Solution:**
1. Used Neon MCP tools to compare schemas: `compare_database_schema`
2. Applied migration to production: `prepare_database_migration` + `complete_database_migration`
3. Redeployed

**Prevention:**
- Always compare dev/production schemas before deploying
- Consider switching to `prisma migrate` for trackable migrations
- Add "sync schema to production" to pre-deploy checklist

**Related Docs:** [DATABASE_SCHEMA_MANAGEMENT.md](./processes/DATABASE_SCHEMA_MANAGEMENT.md)

---

### January 27, 2026 - Vercel Build Failing on Prisma Generate

**Problem:** Vercel builds failed with "Prisma Client not generated" error.

**Root Cause:**
- `prisma generate` wasn't running during the Vercel build
- Prisma Client needs to be generated on the deployment server (different architecture)

**Solution:**
Updated `vercel.json` build command:
```json
{
  "buildCommand": "npx prisma generate && next build"
}
```

**Prevention:**
- Always include `prisma generate` in production build commands
- The `postinstall` script in `package.json` helps but isn't always reliable on all platforms

---

### January 26, 2026 - Next.js Image Component Blocking External URLs

**Problem:** GitHub profile images not loading, showing broken image placeholder.

**Root Cause:**
- Next.js Image component requires explicit allowlisting of external domains
- GitHub uses `avatars.githubusercontent.com` for profile pictures

**Solution:**
Added to `next.config.ts`:
```typescript
images: {
  remotePatterns: [
    { protocol: "https", hostname: "github.com" },
    { protocol: "https", hostname: "avatars.githubusercontent.com" },
  ],
}
```

**Prevention:**
- When adding external images, immediately check if domain is in `remotePatterns`
- Consider using a catch-all pattern for trusted CDNs (with caution)

---

### January 25, 2026 - NextAuth Session Not Available in Server Components

**Problem:** `session` was `null` in server components even when user was logged in.

**Root Cause:**
- Was using `useSession()` hook (client-side only) in server components
- Server components need to use `auth()` from the auth config

**Solution:**
```typescript
// Server Component - CORRECT
import { auth } from "@/lib/auth";
const session = await auth();

// Client Component - CORRECT
import { useSession } from "next-auth/react";
const { data: session } = useSession();
```

**Prevention:**
- Server Components: use `auth()`
- Client Components: use `useSession()`
- Check if component has `"use client"` directive before choosing

---

### January 24, 2026 - Prisma Unique Constraint Error on Upsert

**Problem:** `prisma.submission.upsert()` failing with unique constraint violation.

**Root Cause:**
- The `where` clause didn't match the actual unique constraint in schema
- Schema had `@@unique([userId, regionId, birdName, year, month])`
- Was only passing `{ id }` in where clause

**Solution:**
```typescript
// Use the compound unique constraint
await prisma.submission.upsert({
  where: {
    userId_regionId_birdName_year_month: {
      userId,
      regionId,
      birdName,
      year,
      month,
    },
  },
  // ...
});
```

**Prevention:**
- Always check `schema.prisma` for `@@unique` constraints
- Prisma generates typed helpers for compound uniques: `fieldName1_fieldName2_...`

---

### January 23, 2026 - React Hydration Mismatch with Portals

**Problem:** Console error: "Hydration failed because the initial UI does not match what was rendered on the server."

**Root Cause:**
- Using `createPortal(content, document.body)` in a component
- `document.body` doesn't exist during server-side rendering

**Solution:**
```typescript
const [mounted, setMounted] = useState(false);

useEffect(() => {
  setMounted(true);
}, []);

// Only render portal after mount
{mounted && createPortal(<Menu />, document.body)}
```

**Prevention:**
- Any code accessing `document` or `window` must be wrapped in useEffect or checked with `typeof window !== 'undefined'`
- Use the `mounted` pattern for portals

---

### [2026-07-26] - Joker grouping broken by mixed group-name schemes + unscoped bird lookup

**Problem:**
Users reported wrong joker counts: Kenya user's 6 flycatchers counted as only 3, egrets+herons merged into one group, suspected Latin-name ("capensis") grouping.

**Root Cause:**
Two independent issues. (1) EA/WA regions had long taxonomic `groupName`s ("Herons, Egrets and Bitterns") while SA/NL used short name-derived ones ("Heron"). (2) `getUserJokerInfo` looked up `Bird` by `fullName` without region filter — birds existing in multiple regions got a nondeterministic groupName. There was never any Latin-name matching; grouping is purely `Bird.groupName` data.

**Solution:**
Extracted region-scoped, session-free computation into `src/lib/joker-groups.ts` (lookup by `(fullName, regionId)`); normalized 2,735 EA/WA groupNames to the short scheme (`scripts/audit-group-names.ts` + `normalize-group-names.ts`); recalculated all 2026 group jokers (`scripts/recalc-all-jokers.ts`, bonus jokers preserved).

**Prevention:**
- New bird data must use the short group scheme (groupName ≈ last word of common name)
- Never look up `Bird` by `fullName` alone — always scope by region; match species across regions by `scientificName` (277 species have different common names per region)
- Scripts needing joker recalc must use `joker-groups.ts` — `recalculateJokers` server action needs an auth session context

---

### [2026-07-26] - Wrong-email accounts: submissions and form responses land on duplicate users

**Problem:**
Shaun submitted May under a second Google account (`shaun.wytske@`), so his May birds/jokers were invisible; Dave Gear filled the joker Google Form with a second email, which matched an *empty* duplicate User instead of failing visibly.

**Root Cause:**
Google OAuth silently creates a new User for any Google account. Form-joker processing matches responses by exact email, so a duplicate account "matches" and absorbs bonus jokers.

**Solution:**
One-off `scripts/fix-shaun-may.ts` (move submissions + UserJoker, delete duplicate rows/user); `EMAIL_ALIASES` map in `form-joker-actions.ts` canonicalizes known wrong emails before matching.

**Prevention:**
- When a user reports "missing" submissions/jokers, first check for a second User with a similar email
- Add new aliases to `EMAIL_ALIASES`; delete empty duplicate accounts
- Fix scripts: dry-run by default, `--apply` to execute, test on a Neon branch first

---

### [2026-10-24] - groupName lives in TWO places: DB and the Excel workbook

**Problem:**
Hyphenated group names fragment joker families (NL "Common Wood-Pigeon" → group "Wood-Pigeon" while "Rock Pigeon" → "Pigeon"; 57 single-member hyphenated groups across regions can never earn of-a-kind jokers). Worse: the July normalization fixed `Bird.groupName` in the DB only.

**Root Cause:**
SA/NL groupNames come verbatim from the hand-maintained "Group Name" column in `prisma/Bird Species Database.xlsx` (inconsistent hyphenation at source). The July audit's `lastWord()` splits on whitespace only, so it propagated hyphenated tails into EA/WA and minted new ones. And `upsert-regions.ts` overwrites `groupName` whenever the sheet differs — so the xlsx is a second source of truth that silently REVERTS any DB-only rename on the next `npm run db:upsert-regions` (currently divergent for all 2,735 EA/WA birds).

**Solution:**
`scripts/audit-hyphen-groups.ts` proposes merges (hyphen-tail → existing group, case folds, bracket junk) into `scripts/data/hyphen-group-mapping.json`; apply with `normalize-group-names.ts --mapping=... --apply`, then `recalc-all-jokers.ts` (now auto-ranges months 1..current). Pending Dale's rules sign-off before applying mid-season.

**Prevention:**
- Any groupName change must be mirrored in `prisma/Bird Species Database.xlsx` or it will be reverted by the next upsert
- Group merges change historical joker balances on recalc — review `joker-recalc-diff.csv` and announce (July precedent)

---

### [2026-12-02] - Month cut-off: November birds landed in December (data fix on V1 prod)

**Problem:** November closed at midnight SAST. Brett Scott (USA, ~19:00 on 30 Nov his time), Shaun Chamberlain (Netherlands, 23:37 his time) and Dale Kretzinger (entering late on 2 Dec) all had their full November entries saved as **December**, with 0 November rows. The November elimination cron had already spent a joker for each of them.

**Root Cause:**
- The challenge month is fixed to SAST midnight, so players abroad (or entering late) land in the next month.
- December has 31 days, so the cap is 31. Shaun and Dale each entered **31**, which is one over November's cap of 30.

**Solution (one-off, run against V1 prod):**
1. **Find the right DB first.** In `birds-app/.env`, `DATABASE_URL` is the **dev** Neon branch (`ep-orange-wind`), which only has data up to Jan 2026. Production is **`DATABASE_URL_PRODUCTION`** (`ep-holy-brook`). Run scripts with `export DATABASE_URL="$DATABASE_URL_PRODUCTION"`. Always check the data is real (user count, months present, latest `createdAt`) before writing.
2. **Remove the over-cap extra** (Luke's decision): delete Shaun's 31st bird (Carrion Crow, added 29 s after his batch). For Dale, delete **Joker #19** (19 jokers played where 18 were needed) and refund it.
3. **Move the rows:** set `Submission.month` 12 → 11 per user in one transaction. Renumber joker rows (`🃏 Joker #n`) after November's own to avoid unique-key clashes. Check the November cap. Recalculate group jokers for Nov and Dec.
4. **Elimination:** with 30 in November they meet the threshold, so nobody is eliminated. Luke chose **not** to refund the joker the November cron spent. The move script refunded it to January automatically, so it had to be reversed by hand (`usedJokers + 1` on month 1).
5. **Ghost December rows:** recalculating group jokers *upserts* a December `UserJoker` record. All-zero records made the three players appear on the December leaderboard with 0 birds. Fix: delete Dec records where group, bonus, total and used are all 0 and the player has no Dec rows. The app recreates them on the next submission.
6. **Form bonus:** Brett's form (750 km penalty −3) was timestamped 1 Dec, so the −3 sat on his December record. Luke deleted his sheet row, and the −3 record was deleted by hand (see the joker notes below).

**Joker accounting to know:**
- A joker play (`useJokerForImmunity`) creates the joker row **and** adds `usedJokers + 1` on the **oldest** month with a free joker (FIFO). Deleting a joker row does **not** refund it, and the app's normal delete skips joker rows. To refund, delete the row and decrement `usedJokers` on the latest month that was charged (the "frontier", e.g. month 7 for Dale).
- `processFormJokersCore` / `reprocess-form-jokers.ts` only **sets** the bonus for players who **have** a response that month. It never resets a player with no row back to 0, and it returns early if the month has no responses. Deleting a sheet row does not clear a bonus already stored. The month a bonus lands in comes from the response **timestamp** (re-date to `30/11/2026 23:59:59` to move it).
- The sheet only affects bonus jokers. Which month **birds** count in is purely `Submission.month` in the DB.

**Prevention:**
- For next month-end: same steps. The one-off script (`move-dec-to-nov-2026.ts`) was deleted after use, so rebuild it from the steps above if needed. Settle these decisions **before** applying: what happens to the over-cap extra, and whether to refund the cron joker.
- Check the target DB host/data before any prod write. A handoff named the dev URL as prod.

### [2026-12-02] - Leaderboard hid active players (PR #7)

**Problem:** After the fix, Dale and Brett "weren't in November": they didn't show on Community → Leaderboard.

**Root Cause:** The leaderboard counts **real birds only** (`isJokerSubmission: false`; 🃏 is jokers *earned*, used as the tie-breaker). The client then showed only the top **5** (`entries.slice(0, 5)`) of the server's top **10**. Joker-heavy players (Dale 12 real, Brett 5) ranked 6th and 7th and were hidden.

**Solution:** The Main Challenge (`active`) filter lists **every non-eliminated player who took part in that period, by submitting a bird OR playing a joker** (any `Submission` row, joker rows included), with no cap. Joker-only players show at 0 birds. Players with only a `UserJoker` record and no submissions are not listed. `rankLeaderboard` takes an optional `participants` list. The component has an optional `maxEntries`, and the compact region/activity board keeps `maxEntries={5}`.

**Mistake along the way:** PR #7 first padded the board with every non-eliminated player of the year. That listed 10 people at 0 who hadn't played that month. Luke's rule: *the board shows active players still in the game for that month, not everyone*. Fixed in the follow-up PR.

**Prevention:** If someone "isn't on the leaderboard", check the real-bird count and the display caps before suspecting the data. Before shipping, confirm who a list should include with Luke. "Not eliminated" ≠ "still playing".

### [2026-12-02] - Production deploy silently failed for 4 days (Neon P1001)

**Problem:** The PR #5 merge (28 Nov) never went live. Production kept serving PR #6, and nobody noticed until a later merge.

**Root Cause:** V1's build runs `prisma migrate deploy` against the live DB. Neon didn't wake in time: `P1001: Can't reach database server at ep-holy-brook…`. This was a temporary failure, not a code error.

**Solution:** The next merge (PR #7) built fine. To recover immediately, use Vercel → Deployments → **Redeploy**.

**Prevention:** After merging to `main`, confirm the **Production** deployment is Ready (`vercel ls bird-submissions`). A branch push only builds a **Preview**, and Preview has no `DATABASE_URL`.

---

## Template for New Entries

Copy this template when adding new learnings:

```markdown
### [Date] - Title

**Problem:**

**Root Cause:**

**Solution:**

**Prevention:**

**Related Docs:** (optional)
```

---

## Quick Reference: Common Gotchas

| Issue | Quick Fix |
|-------|-----------|
| DD/MM/YYYY timestamps from Google Forms | Use `parseTimestamp()` — never `new Date()` on locale strings |
| Prisma types out of sync | `npx prisma generate` |
| Schema not in production | Compare schemas, apply migration |
| External images broken | Add domain to `next.config.ts` remotePatterns |
| Session null in server component | Use `auth()` not `useSession()` |
| Hydration mismatch | Check for `document`/`window` access, use `mounted` state |
| Build fails on Vercel | Check build command includes `prisma generate` |
| Unique constraint error | Check `@@unique` in schema, use compound key |
| Route handler returns 404 | Don't use `"use server"` on `route.ts` — it's for Server Actions only |
| Vercel Cron not firing | Check `CRON_SECRET` is set (Production only), check route is registered |
| Duplicate deploy failures | Check Vercel dashboard for multiple projects on same repo — delete extras |
| Prisma P3009 failed migration | Check `_prisma_migrations` table, verify column exists, mark as applied |
| Blob upload "failed to retrieve client token" | Store connected with custom env prefix → var is `BLOB_READ_WRITE_TOKEN_READ_WRITE_TOKEN`, not the default name. Pass `token: getBlobToken()` (src/lib/blob-token.ts) to `handleUpload`/`del` |
| Can't read a Vercel env value locally | Sensitive vars pull as empty strings via `vercel env pull` — fix in code instead of copying the secret |
| `tsc`/`next build` fails after a Next upgrade with `PrefetchForTypeCheckInternal` errors in `.next/dev/types` | Stale dev-server type output from the old version (tsconfig includes `.next/dev/types/**`). Delete `.next/dev/types` (or all of `.next`) and rebuild. Vercel is unaffected — it builds from a clean checkout |

| Script hits a DB with only Jan 2026 data | That's the dev branch (`DATABASE_URL`, `ep-orange-wind`). Prod = `DATABASE_URL_PRODUCTION` (`ep-holy-brook`) |
| Prod deploy Error `P1001: Can't reach database server` | Neon cold start during `prisma migrate deploy`. Redeploy in Vercel |
| Merged but change not live | Check the **Production** deployment is Ready, not just the Preview |
| Player "missing" from leaderboard | Main Challenge = not eliminated **and** has a bird or joker row that month; ranked by real birds. Check both |
| Player shows in a month with 0 birds | Empty `UserJoker` record for that month (e.g. after a joker recalc). Safe to delete if all zeros and no rows |
| Deleted a joker row, joker not back | App never refunds on delete. Decrement `usedJokers` on the month it was charged from |
| Deleted a form row, bonus still there | Reprocess only updates players with a response. Clear the `UserJoker` bonus by hand |

---

*Keep this file updated as you learn!*
