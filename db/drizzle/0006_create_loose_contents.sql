CREATE TABLE "loose_contents" (
	"prototype_id" text NOT NULL,
	"hash" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "loose_contents_prototype_id_hash_pk" PRIMARY KEY("prototype_id","hash"),
	CONSTRAINT "loose_contents_hash_format" CHECK ("loose_contents"."hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "loose_contents" ADD CONSTRAINT "loose_contents_prototype_id_prototypes_id_fk" FOREIGN KEY ("prototype_id") REFERENCES "public"."prototypes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loose_contents_since" ON "loose_contents" USING btree ("since");