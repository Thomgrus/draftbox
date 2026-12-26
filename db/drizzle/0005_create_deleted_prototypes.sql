CREATE TABLE "deleted_prototypes" (
	"id" text PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "deleted_prototypes_id_format" CHECK ("deleted_prototypes"."id" ~ '^[a-z0-9]{12}$')
);
