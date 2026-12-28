CREATE TABLE "agent_allowances" (
	"person" text NOT NULL,
	"client_id" text NOT NULL,
	"spent" integer NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_allowances_person_client_id_pk" PRIMARY KEY("person","client_id"),
	CONSTRAINT "agent_allowances_person_present" CHECK ("agent_allowances"."person" <> ''),
	CONSTRAINT "agent_allowances_client_id_present" CHECK ("agent_allowances"."client_id" <> ''),
	CONSTRAINT "agent_allowances_spent_positive" CHECK ("agent_allowances"."spent" > 0)
);
