CREATE TABLE "publishing_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"grant_id" text NOT NULL,
	"prototype_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "publishing_tickets_id_format" CHECK ("publishing_tickets"."id" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "publishing_tickets" ADD CONSTRAINT "publishing_tickets_grant_id_authorization_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."authorization_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_tickets" ADD CONSTRAINT "publishing_tickets_prototype_id_prototypes_id_fk" FOREIGN KEY ("prototype_id") REFERENCES "public"."prototypes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publishing_tickets_grant_id" ON "publishing_tickets" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "publishing_tickets_prototype_id" ON "publishing_tickets" USING btree ("prototype_id");--> statement-breakpoint
CREATE INDEX "publishing_tickets_expires_at" ON "publishing_tickets" USING btree ("expires_at");