ALTER TABLE "prototype_versions" DROP CONSTRAINT "prototype_versions_client_format";--> statement-breakpoint
ALTER TABLE "authorization_grants" ADD COLUMN "account_id" text GENERATED ALWAYS AS ((payload ->> 'accountId')) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "authorization_grants" ADD COLUMN "client_id" text GENERATED ALWAYS AS ((payload ->> 'clientId')) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "authorization_grants_account_id" ON "authorization_grants" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "prototype_versions" ADD CONSTRAINT "prototype_versions_client_length" CHECK (char_length("prototype_versions"."client") <= 2048);