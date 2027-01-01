CREATE TABLE "prototype_previews" (
	"prototype_id" text PRIMARY KEY NOT NULL,
	"number" integer NOT NULL,
	"picture" "bytea",
	"failures" smallint NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prototype_previews_picture_or_failures" CHECK (CASE WHEN "prototype_previews"."picture" IS NULL THEN "prototype_previews"."failures" > 0 ELSE "prototype_previews"."failures" = 0 END)
);
--> statement-breakpoint
ALTER TABLE "prototype_previews" ADD CONSTRAINT "prototype_previews_prototype_id_number_prototype_versions_prototype_id_number_fk" FOREIGN KEY ("prototype_id","number") REFERENCES "public"."prototype_versions"("prototype_id","number") ON DELETE cascade ON UPDATE no action;