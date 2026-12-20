// The tables, and what a query may read along with a row in the same
// statement, and so from the same state. No migration comes from this file.
import { relations } from "drizzle-orm";
import {
  prototypeVersions,
  prototypeViewers,
  spaces,
  spaceViewers,
  versionFiles,
} from "./schema.ts";

export * from "./schema.ts";

export const spacesRelations = relations(spaces, ({ many }) => ({
  viewers: many(spaceViewers),
  prototypeViewers: many(prototypeViewers),
}));

export const spaceViewersRelations = relations(spaceViewers, ({ one }) => ({
  space: one(spaces, {
    fields: [spaceViewers.spaceSlug],
    references: [spaces.slug],
  }),
}));

export const prototypeViewersRelations = relations(
  prototypeViewers,
  ({ one }) => ({
    space: one(spaces, {
      fields: [prototypeViewers.spaceSlug],
      references: [spaces.slug],
    }),
  }),
);

export const prototypeVersionsRelations = relations(
  prototypeVersions,
  ({ many }) => ({ files: many(versionFiles) }),
);

export const versionFilesRelations = relations(versionFiles, ({ one }) => ({
  version: one(prototypeVersions, {
    fields: [versionFiles.prototypeId, versionFiles.number],
    references: [prototypeVersions.prototypeId, prototypeVersions.number],
  }),
}));
