CREATE TABLE "prototype_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"prototype_id" text NOT NULL,
	CONSTRAINT "prototype_sessions_id_format" CHECK ("prototype_sessions"."id" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "prototype_sessions" ADD CONSTRAINT "prototype_sessions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prototype_sessions" ADD CONSTRAINT "prototype_sessions_prototype_id_prototypes_id_fk" FOREIGN KEY ("prototype_id") REFERENCES "public"."prototypes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prototype_sessions_session_id" ON "prototype_sessions" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "prototype_sessions_prototype_id" ON "prototype_sessions" USING btree ("prototype_id");