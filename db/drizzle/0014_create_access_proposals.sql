CREATE TABLE "access_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"grant_id" text NOT NULL,
	"prototype_id" text NOT NULL,
	"email" text NOT NULL,
	"proposed_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "access_proposals_id_format" CHECK ("access_proposals"."id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "access_proposals_email_present" CHECK ("access_proposals"."email" <> '')
);
--> statement-breakpoint
ALTER TABLE "access_proposals" ADD CONSTRAINT "access_proposals_grant_id_authorization_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."authorization_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_proposals" ADD CONSTRAINT "access_proposals_prototype_id_prototypes_id_fk" FOREIGN KEY ("prototype_id") REFERENCES "public"."prototypes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_proposals_grant_id" ON "access_proposals" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "access_proposals_prototype_id" ON "access_proposals" USING btree ("prototype_id");--> statement-breakpoint
CREATE INDEX "access_proposals_expires_at" ON "access_proposals" USING btree ("expires_at");