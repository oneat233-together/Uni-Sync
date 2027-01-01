ALTER TABLE "groups" ADD COLUMN "software_ids" JSONB NOT NULL DEFAULT '[]'::jsonb;
