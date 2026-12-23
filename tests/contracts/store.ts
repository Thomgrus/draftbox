import type {
  PassRepository,
  PrototypeRepository,
  PrototypeSessionRepository,
  PrototypeVersionRepository,
  SessionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../src/domain/prototype.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";

// The repositories of one storage, which see each other's writes.
export type Store = {
  readonly spaces: SpaceRepository;
  readonly access: SpaceAccessRepository;
  readonly prototypes: PrototypeRepository;
  readonly versions: PrototypeVersionRepository;
  readonly sessions: SessionRepository;
  readonly prototypeSessions: PrototypeSessionRepository;
  readonly passes: PassRepository;
};

// Hands over a storage that holds nothing.
export type OpenStore = () => Promise<Store>;

export const owner = unwrap(parseEmail("owner@example.com"));
export const viewer = unwrap(parseEmail("viewer@example.com"));
export const guest = unwrap(parseEmail("guest@example.com"));

export function space(slug: string, name = "Landing pages"): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName(name)),
    createdAt: new Date("2026-01-01T10:00:00.123Z"),
  };
}

export function prototypeOf(
  id: string,
  spaceOf: Space,
  label = "Hero v2",
): Prototype {
  return {
    id: unwrap(parsePrototypeId(id)),
    spaceId: spaceOf.slug,
    label: unwrap(parsePrototypeLabel(label)),
    createdAt: new Date("2026-01-02T10:00:00.456Z"),
  };
}

export const landing = space("k3x9q2m7a1b4");
export const clients = space("a1b2c3d4e5f6", "Clients");
export const hero = prototypeOf("p1aaaaaaaaaa", landing);
export const pricing = prototypeOf("p2aaaaaaaaaa", landing, "Pricing");
export const portal = prototypeOf("p3aaaaaaaaaa", clients, "Portal");

// The answer of a limit that nothing reaches.
export const always = () => true;
