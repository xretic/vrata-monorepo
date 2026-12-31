ALTER TABLE "vrata"."realms" ADD COLUMN "created_by" uuid;--> statement-breakpoint
CREATE INDEX "realms_created_by_idx" ON "vrata"."realms" USING btree ("created_by") WHERE created_by is not null;