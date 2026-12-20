CREATE TABLE "prototype_versions" (
	"prototype_id" text NOT NULL,
	"number" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prototype_versions_prototype_id_number_pk" PRIMARY KEY("prototype_id","number"),
	CONSTRAINT "prototype_versions_number_positive" CHECK ("prototype_versions"."number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "prototype_viewers" (
	"space_slug" text NOT NULL,
	"prototype_id" text NOT NULL,
	"email" text NOT NULL,
	CONSTRAINT "prototype_viewers_prototype_id_email_pk" PRIMARY KEY("prototype_id","email"),
	CONSTRAINT "prototype_viewers_email_present" CHECK ("prototype_viewers"."email" <> '')
);
--> statement-breakpoint
CREATE TABLE "prototypes" (
	"id" text PRIMARY KEY NOT NULL,
	"space_slug" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "prototypes_id_space_slug" UNIQUE("id","space_slug"),
	CONSTRAINT "prototypes_id_format" CHECK ("prototypes"."id" ~ '^[a-z0-9]{12}$'),
	CONSTRAINT "prototypes_label_present" CHECK ("prototypes"."label" <> '')
);
--> statement-breakpoint
CREATE TABLE "space_viewers" (
	"space_slug" text NOT NULL,
	"email" text NOT NULL,
	CONSTRAINT "space_viewers_space_slug_email_pk" PRIMARY KEY("space_slug","email"),
	CONSTRAINT "space_viewers_email_present" CHECK ("space_viewers"."email" <> '')
);
--> statement-breakpoint
CREATE TABLE "spaces" (
	"slug" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_email" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "spaces_slug_format" CHECK ("spaces"."slug" ~ '^[a-z0-9]{12}$'),
	CONSTRAINT "spaces_name_present" CHECK ("spaces"."name" <> ''),
	CONSTRAINT "spaces_owner_email_present" CHECK ("spaces"."owner_email" <> '')
);
--> statement-breakpoint
CREATE TABLE "version_files" (
	"prototype_id" text NOT NULL,
	"number" integer NOT NULL,
	"path" text NOT NULL,
	"hash" text NOT NULL,
	"size" bigint NOT NULL,
	CONSTRAINT "version_files_prototype_id_number_path_pk" PRIMARY KEY("prototype_id","number","path"),
	CONSTRAINT "version_files_path_present" CHECK ("version_files"."path" <> ''),
	CONSTRAINT "version_files_hash_format" CHECK ("version_files"."hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "version_files_size_not_negative" CHECK ("version_files"."size" >= 0)
);
--> statement-breakpoint
ALTER TABLE "prototype_versions" ADD CONSTRAINT "prototype_versions_prototype_id_prototypes_id_fk" FOREIGN KEY ("prototype_id") REFERENCES "public"."prototypes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prototype_viewers" ADD CONSTRAINT "prototype_viewers_prototype_id_space_slug_prototypes_id_space_slug_fk" FOREIGN KEY ("prototype_id","space_slug") REFERENCES "public"."prototypes"("id","space_slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_space_slug_spaces_slug_fk" FOREIGN KEY ("space_slug") REFERENCES "public"."spaces"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_viewers" ADD CONSTRAINT "space_viewers_space_slug_spaces_slug_fk" FOREIGN KEY ("space_slug") REFERENCES "public"."spaces"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_files" ADD CONSTRAINT "version_files_prototype_id_number_prototype_versions_prototype_id_number_fk" FOREIGN KEY ("prototype_id","number") REFERENCES "public"."prototype_versions"("prototype_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prototype_viewers_space_slug" ON "prototype_viewers" USING btree ("space_slug");--> statement-breakpoint
CREATE INDEX "prototypes_space_slug" ON "prototypes" USING btree ("space_slug");--> statement-breakpoint
CREATE INDEX "space_viewers_email" ON "space_viewers" USING btree ("email");--> statement-breakpoint
CREATE INDEX "spaces_owner_email" ON "spaces" USING btree ("owner_email");