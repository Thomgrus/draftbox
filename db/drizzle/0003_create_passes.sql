CREATE TABLE "passes" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"prototype_id" text NOT NULL,
	"challenge" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	CONSTRAINT "passes_id_format" CHECK ("passes"."id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "passes_challenge_format" CHECK ("passes"."challenge" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
DROP INDEX "prototype_sessions_session_id";--> statement-breakpoint
ALTER TABLE "passes" ADD CONSTRAINT "passes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "passes_session_id" ON "passes" USING btree ("session_id");--> statement-breakpoint
ALTER TABLE "prototype_sessions" ADD CONSTRAINT "prototype_sessions_session_prototype" UNIQUE("session_id","prototype_id");