-- Reactions were dropped before launch. 20261129000000_reactions already ran
-- on the preview database, so this undoes it everywhere rather than leaving
-- an orphaned table behind.

-- DropTable
DROP TABLE "Reaction";

-- DropEnum
DROP TYPE "ReactionKind";
