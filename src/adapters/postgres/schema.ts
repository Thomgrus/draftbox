import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

// The domain decides what a valid value is. A check below repeats a rule only
// where SQL states it exactly as the domain does.

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull();

// Bytes as they are, which Drizzle has no column for.
const bytea = customType<{ data: Uint8Array }>({ dataType: () => "bytea" });

export const spaces = pgTable(
  "spaces",
  {
    slug: text().primaryKey(),
    name: text().notNull(),
    // A space has exactly one owner, so the owner is a column, not a row.
    ownerEmail: text("owner_email").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check("spaces_slug_format", sql`${table.slug} ~ '^[a-z0-9]{12}$'`),
    check("spaces_name_present", sql`${table.name} <> ''`),
    check("spaces_owner_email_present", sql`${table.ownerEmail} <> ''`),
    index("spaces_owner_email").on(table.ownerEmail),
  ],
);

export const spaceViewers = pgTable(
  "space_viewers",
  {
    spaceSlug: text("space_slug")
      .notNull()
      .references(() => spaces.slug),
    email: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.spaceSlug, table.email] }),
    check("space_viewers_email_present", sql`${table.email} <> ''`),
    index("space_viewers_email").on(table.email),
  ],
);

export const prototypes = pgTable(
  "prototypes",
  {
    id: text().primaryKey(),
    spaceSlug: text("space_slug")
      .notNull()
      .references(() => spaces.slug),
    label: text().notNull(),
    createdAt: createdAt(),
    // Changes each time the sweep has finished removing contents of the
    // prototype from the storage, to a value that no prototype had: what
    // was found in the storage before is not known to be there after.
    removal: bigint({ mode: "bigint" }).generatedByDefaultAsIdentity(),
    // Since when anyone who has the address opens it. Null when only those
    // it is shared with do.
    publicSince: timestamp("public_since", { withTimezone: true }),
  },
  (table) => [
    check("prototypes_id_format", sql`${table.id} ~ '^[a-z0-9]{12}$'`),
    check("prototypes_label_present", sql`${table.label} <> ''`),
    // Lets prototype_viewers reference a prototype together with its space.
    unique("prototypes_id_space_slug").on(table.id, table.spaceSlug),
    index("prototypes_space_slug").on(table.spaceSlug),
  ],
);

// A prototype that was deleted, while the storage may still have its files.
// The row goes once they are removed. Until then no prototype gets its id,
// which is where the storage keeps the files of a prototype.
export const deletedPrototypes = pgTable(
  "deleted_prototypes",
  {
    id: text().primaryKey(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("deleted_prototypes_id_format", sql`${table.id} ~ '^[a-z0-9]{12}$'`),
  ],
);

export const prototypeViewers = pgTable(
  "prototype_viewers",
  {
    spaceSlug: text("space_slug").notNull(),
    prototypeId: text("prototype_id").notNull(),
    email: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.prototypeId, table.email] }),
    // A space shares only its own prototypes.
    foreignKey({
      columns: [table.prototypeId, table.spaceSlug],
      foreignColumns: [prototypes.id, prototypes.spaceSlug],
    }),
    check("prototype_viewers_email_present", sql`${table.email} <> ''`),
    index("prototype_viewers_space_slug").on(table.spaceSlug),
    index("prototype_viewers_email").on(table.email),
  ],
);

export const prototypeVersions = pgTable(
  "prototype_versions",
  {
    prototypeId: text("prototype_id")
      .notNull()
      .references(() => prototypes.id),
    number: integer().notNull(),
    createdAt: createdAt(),
    // Of the agent that published it. Null when a person did.
    client: text(),
  },
  (table) => [
    // Two publications of one prototype never store the same number.
    primaryKey({ columns: [table.prototypeId, table.number] }),
    check("prototype_versions_number_positive", sql`${table.number} >= 1`),
    check(
      "prototype_versions_client_length",
      sql`char_length(${table.client}) <= 2048`,
    ),
  ],
);

export const versionFiles = pgTable(
  "version_files",
  {
    prototypeId: text("prototype_id").notNull(),
    number: integer().notNull(),
    path: text().notNull(),
    hash: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.prototypeId, table.number, table.path] }),
    foreignKey({
      columns: [table.prototypeId, table.number],
      foreignColumns: [prototypeVersions.prototypeId, prototypeVersions.number],
    }),
    check("version_files_path_present", sql`${table.path} <> ''`),
    check("version_files_hash_format", sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
    check("version_files_size_not_negative", sql`${table.size} >= 0`),
  ],
);

// What the entry page of a version looks like, or how many times nobody
// could tell. One row for each prototype at most, which goes with its
// version, in the transaction that deletes it, whatever that is.
export const prototypePreviews = pgTable(
  "prototype_previews",
  {
    prototypeId: text("prototype_id").primaryKey(),
    number: integer().notNull(),
    picture: bytea(),
    failures: smallint().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.prototypeId, table.number],
      foreignColumns: [prototypeVersions.prototypeId, prototypeVersions.number],
    }).onDelete("cascade"),
    check(
      "prototype_previews_picture_or_failures",
      sql`CASE WHEN ${table.picture} IS NULL THEN ${table.failures} > 0 ELSE ${table.failures} = 0 END`,
    ),
  ],
);

// A content that the storage may hold for a prototype while no version
// uses it: a version being prepared named it, or a version that is no
// longer kept had it. The sweep looks at it once no upload target made
// before that instant can still work. When no version uses it then, the
// sweep writes down since when it is removing it from the storage, and
// the row goes once the storage has.
export const looseContents = pgTable(
  "loose_contents",
  {
    prototypeId: text("prototype_id")
      .notNull()
      .references(() => prototypes.id),
    hash: text().notNull(),
    since: timestamp({ withTimezone: true }).notNull(),
    removingSince: timestamp("removing_since", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.prototypeId, table.hash] }),
    check("loose_contents_hash_format", sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
    // Finds what a sweep is due to look at.
    index("loose_contents_since").on(table.since),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    email: text().notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("sessions_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    check("sessions_email_present", sql`${table.email} <> ''`),
  ],
);

// What a browser shows at the address of one prototype. It ends with the
// session it depends on.
export const prototypeSessions = pgTable(
  "prototype_sessions",
  {
    id: text().primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    prototypeId: text("prototype_id")
      .notNull()
      .references(() => prototypes.id),
  },
  (table) => [
    check("prototype_sessions_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    // One for each prototype a session came to. It also finds those of a
    // session that ends.
    unique("prototype_sessions_session_prototype").on(
      table.sessionId,
      table.prototypeId,
    ),
  ],
);

// What a browser brings from the application to the address of a prototype.
// It ends with the session it depends on. Its prototype is whatever the
// browser named: the application tells no one whether there is one.
export const passes = pgTable(
  "passes",
  {
    id: text().primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    prototypeId: text("prototype_id").notNull(),
    challenge: text().notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("passes_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    check(
      "passes_challenge_format",
      sql`${table.challenge} ~ '^[0-9a-f]{64}$'`,
    ),
    index("passes_session_id").on(table.sessionId),
  ],
);

// What the authorization server stores, for the agents that call for
// someone. The payload of a row is whatever the server hands over, which it
// reads back and checks itself, and each row goes once its time is over.

// An object, as the check of each table has it.
const payload = () =>
  jsonb().$type<{ readonly [key: string]: unknown }>().notNull();
const expiresAt = () =>
  timestamp("expires_at", { withTimezone: true }).notNull();

// What one approval gives one client. Its id is no secret: nothing is
// answered to whoever sends it, and the codes and tokens made from it name
// it.
export const authorizationGrants = pgTable(
  "authorization_grants",
  {
    id: text().primaryKey(),
    payload: payload(),
    // Who gave it, and to which client. Read from the payload, so that they
    // cannot differ.
    accountId: text("account_id")
      .notNull()
      .generatedAlwaysAs(sql`(payload ->> 'accountId')`),
    clientId: text("client_id")
      .notNull()
      .generatedAlwaysAs(sql`(payload ->> 'clientId')`),
    expiresAt: expiresAt(),
  },
  (table) => [
    check("authorization_grants_id_present", sql`${table.id} <> ''`),
    check(
      "authorization_grants_payload_object",
      sql`jsonb_typeof(${table.payload}) = 'object'`,
    ),
    index("authorization_grants_account_id").on(table.accountId),
    index("authorization_grants_expires_at").on(table.expiresAt),
  ],
);

// A code or a token made from a grant. Whoever sends its id is answered, so
// the row has the SHA-256 of the id and never the id: what leaks from the
// database opens nothing. It cannot be stored without its grant, and goes
// with it.
export const authorizationTokens = pgTable(
  "authorization_tokens",
  {
    kind: text({
      enum: ["AuthorizationCode", "AccessToken", "RefreshToken"],
    }).notNull(),
    id: text().notNull(),
    payload: payload(),
    // Read from the payload, so that the two cannot differ.
    grantId: text("grant_id")
      .notNull()
      .generatedAlwaysAs(sql`(payload ->> 'grantId')`)
      .references(() => authorizationGrants.id, { onDelete: "cascade" }),
    expiresAt: expiresAt(),
    // When it was exchanged for tokens, which it is once. A refresh token
    // stays until its time is over, so that it is known when it comes back.
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.id] }),
    check(
      "authorization_tokens_kind_known",
      sql`${table.kind} IN ('AuthorizationCode', 'AccessToken', 'RefreshToken')`,
    ),
    check(
      "authorization_tokens_id_format",
      sql`${table.id} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "authorization_tokens_payload_object",
      sql`jsonb_typeof(${table.payload}) = 'object'`,
    ),
    // The server writes the id in what it hands over.
    check(
      "authorization_tokens_payload_without_id",
      sql`NOT ${table.payload} ? 'jti'`,
    ),
    index("authorization_tokens_grant_id").on(table.grantId),
    index("authorization_tokens_expires_at").on(table.expiresAt),
  ],
);

// What a program shows to publish versions of one prototype for an agent.
// It goes with the grant of the agent and with the prototype, whichever
// goes first: a version of the application that knows of no ticket deletes
// both as this one does.
export const publishingTickets = pgTable(
  "publishing_tickets",
  {
    id: text().primaryKey(),
    grantId: text("grant_id")
      .notNull()
      .references(() => authorizationGrants.id, { onDelete: "cascade" }),
    prototypeId: text("prototype_id")
      .notNull()
      .references(() => prototypes.id, { onDelete: "cascade" }),
    expiresAt: expiresAt(),
  },
  (table) => [
    check("publishing_tickets_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    index("publishing_tickets_grant_id").on(table.grantId),
    index("publishing_tickets_prototype_id").on(table.prototypeId),
    index("publishing_tickets_expires_at").on(table.expiresAt),
  ],
);

// An access that an agent proposes to give, until the person who gave the
// grant answers or its time is over: the one place that keeps the address of
// someone who may never hear of draftbox. It goes with the grant and with the
// prototype, whichever goes first: a version of the application that knows of
// no proposal deletes both as this one does.
export const accessProposals = pgTable(
  "access_proposals",
  {
    id: text().primaryKey(),
    grantId: text("grant_id")
      .notNull()
      .references(() => authorizationGrants.id, { onDelete: "cascade" }),
    prototypeId: text("prototype_id")
      .notNull()
      .references(() => prototypes.id, { onDelete: "cascade" }),
    email: text().notNull(),
    proposedAt: timestamp("proposed_at", { withTimezone: true }).notNull(),
    expiresAt: expiresAt(),
  },
  (table) => [
    check("access_proposals_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    check("access_proposals_email_present", sql`${table.email} <> ''`),
    index("access_proposals_grant_id").on(table.grantId),
    index("access_proposals_prototype_id").on(table.prototypeId),
    index("access_proposals_expires_at").on(table.expiresAt),
  ],
);

// What the agents of one person that go through one client spent of their
// allowance since the window they are in began. Tied to no grant: a new one
// gives no new allowance. No index on the end of the window, which every
// call would have to keep up, for a table of a row for each agent.
export const agentAllowances = pgTable(
  "agent_allowances",
  {
    person: text().notNull(),
    clientId: text("client_id").notNull(),
    spent: integer().notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.person, table.clientId] }),
    check("agent_allowances_person_present", sql`${table.person} <> ''`),
    check("agent_allowances_client_id_present", sql`${table.clientId} <> ''`),
    check("agent_allowances_spent_positive", sql`${table.spent} > 0`),
  ],
);

// What the authorization server keeps of a browser: its session there,
// which is not the one of the application, and each request it is asking
// the person about. The browser sends the id in a cookie, so the row has
// the SHA-256 of it.
export const authorizationSessions = pgTable(
  "authorization_sessions",
  {
    kind: text({ enum: ["Session", "Interaction"] }).notNull(),
    id: text().notNull(),
    payload: payload(),
    // What the tokens of a session name it by. A request has none. Read
    // from the payload, so that the two cannot differ.
    uid: text().generatedAlwaysAs(sql`(payload ->> 'uid')`),
    expiresAt: expiresAt(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.id] }),
    check(
      "authorization_sessions_kind_known",
      sql`${table.kind} IN ('Session', 'Interaction')`,
    ),
    check(
      "authorization_sessions_id_format",
      sql`${table.id} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "authorization_sessions_payload_object",
      sql`jsonb_typeof(${table.payload}) = 'object'`,
    ),
    check(
      "authorization_sessions_payload_without_id",
      sql`NOT ${table.payload} ? 'jti'`,
    ),
    // A request names the session of its browser, and the server writes
    // the cookie of that session along.
    check(
      "authorization_sessions_payload_without_cookie",
      sql`NOT coalesce(${table.payload} -> 'session' ? 'cookie', false)`,
    ),
    index("authorization_sessions_uid").on(table.uid),
    index("authorization_sessions_expires_at").on(table.expiresAt),
  ],
);
