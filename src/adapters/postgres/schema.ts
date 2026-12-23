import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

// The domain decides what a valid value is. A check below repeats a rule only
// where SQL states it exactly as the domain does.

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull();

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
  },
  (table) => [
    check("prototypes_id_format", sql`${table.id} ~ '^[a-z0-9]{12}$'`),
    check("prototypes_label_present", sql`${table.label} <> ''`),
    // Lets prototype_viewers reference a prototype together with its space.
    unique("prototypes_id_space_slug").on(table.id, table.spaceSlug),
    index("prototypes_space_slug").on(table.spaceSlug),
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
  },
  (table) => [
    // Two publications of one prototype never store the same number.
    primaryKey({ columns: [table.prototypeId, table.number] }),
    check("prototype_versions_number_positive", sql`${table.number} >= 1`),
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
      .references(() => prototypes.id, { onDelete: "cascade" }),
  },
  (table) => [
    check("prototype_sessions_id_format", sql`${table.id} ~ '^[0-9a-f]{64}$'`),
    index("prototype_sessions_session_id").on(table.sessionId),
    index("prototype_sessions_prototype_id").on(table.prototypeId),
  ],
);
