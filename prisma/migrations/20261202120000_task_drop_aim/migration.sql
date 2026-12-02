-- A task the person dropped (let go without doing it), and when they now
-- aim to finish one that slipped past its due. Both are set only by the
-- person, so no source sync touches them.
ALTER TABLE "Task" ADD COLUMN "droppedAt" TIMESTAMP(3);
ALTER TABLE "Task" ADD COLUMN "aimBy" TIMESTAMP(3);
