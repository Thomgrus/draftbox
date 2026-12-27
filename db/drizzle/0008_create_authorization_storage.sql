CREATE TABLE "authorization_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "authorization_grants_id_present" CHECK ("authorization_grants"."id" <> ''),
	CONSTRAINT "authorization_grants_payload_object" CHECK (jsonb_typeof("authorization_grants"."payload") = 'object')
);
--> statement-breakpoint
CREATE TABLE "authorization_sessions" (
	"kind" text NOT NULL,
	"id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"uid" text GENERATED ALWAYS AS ((payload ->> 'uid')) STORED,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "authorization_sessions_kind_id_pk" PRIMARY KEY("kind","id"),
	CONSTRAINT "authorization_sessions_kind_known" CHECK ("authorization_sessions"."kind" IN ('Session', 'Interaction')),
	CONSTRAINT "authorization_sessions_id_format" CHECK ("authorization_sessions"."id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "authorization_sessions_payload_object" CHECK (jsonb_typeof("authorization_sessions"."payload") = 'object'),
	CONSTRAINT "authorization_sessions_payload_without_id" CHECK (NOT "authorization_sessions"."payload" ? 'jti'),
	CONSTRAINT "authorization_sessions_payload_without_cookie" CHECK (NOT coalesce("authorization_sessions"."payload" -> 'session' ? 'cookie', false))
);
--> statement-breakpoint
CREATE TABLE "authorization_tokens" (
	"kind" text NOT NULL,
	"id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"grant_id" text GENERATED ALWAYS AS ((payload ->> 'grantId')) STORED NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "authorization_tokens_kind_id_pk" PRIMARY KEY("kind","id"),
	CONSTRAINT "authorization_tokens_kind_known" CHECK ("authorization_tokens"."kind" IN ('AuthorizationCode', 'AccessToken', 'RefreshToken')),
	CONSTRAINT "authorization_tokens_id_format" CHECK ("authorization_tokens"."id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "authorization_tokens_payload_object" CHECK (jsonb_typeof("authorization_tokens"."payload") = 'object'),
	CONSTRAINT "authorization_tokens_payload_without_id" CHECK (NOT "authorization_tokens"."payload" ? 'jti')
);
--> statement-breakpoint
ALTER TABLE "authorization_tokens" ADD CONSTRAINT "authorization_tokens_grant_id_authorization_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."authorization_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "authorization_grants_expires_at" ON "authorization_grants" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "authorization_sessions_uid" ON "authorization_sessions" USING btree ("uid");--> statement-breakpoint
CREATE INDEX "authorization_sessions_expires_at" ON "authorization_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "authorization_tokens_grant_id" ON "authorization_tokens" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "authorization_tokens_expires_at" ON "authorization_tokens" USING btree ("expires_at");