import { expect, test } from "vitest";
import { explainVisit } from "../../src/application/explain-visit.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { versionAfter } from "../../src/domain/version.ts";
import {
  files,
  hero,
  landing,
  owner,
  pricing,
  publishIn,
} from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const guest = unwrap(parseEmail("guest@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));
const missing = unwrap(parsePrototypeId("p9aaaaaaaaaa"));

test("tells who may view a prototype whether it has a version, and anyone else nothing of it", async () => {
  const access = unwrap(
    grant(foundSpaceAccess(owner), owner, guest, {
      scope: "prototype",
      prototypeId: hero.id,
    }),
  );
  const store = inMemoryStore({
    spaces: [{ space: landing, access }],
    prototypes: [hero, pricing],
  });
  await publishIn(store, hero.id, (latest) =>
    versionAfter(latest, {
      prototypeId: hero.id,
      files,
      createdAt: new Date("2026-03-01T00:00:00Z"),
      client: undefined,
    }),
  );
  const explain = explainVisit(store);
  const told = (viewer: typeof owner, prototypeId: typeof missing) =>
    explain.execute({ viewer, prototypeId });

  expect(await told(guest, hero.id)).toMatchObject({
    ok: true,
    value: { prototype: { label: hero.label }, published: true },
  });
  expect(await told(owner, pricing.id)).toMatchObject({
    ok: true,
    value: { prototype: { label: pricing.label }, published: false },
  });
  const nothing = { ok: false, error: "prototype-not-found" };
  expect(await told(stranger, hero.id)).toEqual(nothing);
  expect(await told(stranger, pricing.id)).toEqual(nothing);
  expect(await told(guest, pricing.id)).toEqual(nothing);
  expect(await told(stranger, missing)).toEqual(nothing);
});
