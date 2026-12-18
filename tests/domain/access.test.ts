import { describe, expect, test } from "vitest";
import {
  type AccessTarget,
  canViewPrototype,
  foundSpaceAccess,
  grant,
  revoke,
  roleOf,
  type SpaceAccess,
} from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { unwrap } from "../unwrap.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const viewer = unwrap(parseEmail("viewer@example.com"));
const outsider = unwrap(parseEmail("outsider@example.com"));
const prototypeId = unwrap(parsePrototypeId("p1aaaaaaaaaa"));
const otherPrototypeId = unwrap(parsePrototypeId("p2aaaaaaaaaa"));
const wholeSpace: AccessTarget = { scope: "space" };
const onePrototype: AccessTarget = {
  scope: "prototype",
  prototypeId,
};

const founded = foundSpaceAccess(owner);

function granted(access: SpaceAccess, email: Email, target: AccessTarget) {
  return unwrap(grant(access, owner, email, target));
}

function revoked(access: SpaceAccess, email: Email, target: AccessTarget) {
  return unwrap(revoke(access, owner, email, target));
}

describe("foundSpaceAccess", () => {
  test("makes the founder the only one who can view", () => {
    expect(roleOf(founded, owner)).toBe("owner");
    expect(canViewPrototype(founded, prototypeId, owner)).toBe(true);
    expect(canViewPrototype(founded, prototypeId, viewer)).toBe(false);
  });
});

describe("canViewPrototype", () => {
  test("lets a viewer of the space see every prototype", () => {
    const access = granted(founded, viewer, wholeSpace);

    expect(canViewPrototype(access, prototypeId, viewer)).toBe(true);
    expect(canViewPrototype(access, otherPrototypeId, viewer)).toBe(true);
  });

  test("lets someone shared one prototype see only that prototype", () => {
    const access = granted(founded, viewer, onePrototype);

    expect(canViewPrototype(access, prototypeId, viewer)).toBe(true);
    expect(canViewPrototype(access, otherPrototypeId, viewer)).toBe(false);
    expect(canViewPrototype(access, prototypeId, outsider)).toBe(false);
  });
});

describe.each([
  ["grant", grant],
  ["revoke", revoke],
] as const)("%s", (_, change) => {
  test.each([
    ["someone with no access", outsider],
    ["a viewer of the space", viewer],
  ])("refuses %s as the actor", (_, actor) => {
    const access = granted(founded, viewer, wholeSpace);

    expect(change(access, actor, outsider, wholeSpace)).toEqual({
      ok: false,
      error: "not-owner",
    });
  });
});

describe("grant", () => {
  test("gives a viewer role on the space", () => {
    expect(roleOf(granted(founded, viewer, wholeSpace), viewer)).toBe("viewer");
  });

  test("never demotes an owner granted the space", () => {
    expect(roleOf(granted(founded, owner, wholeSpace), owner)).toBe("owner");
  });
});

describe("revoke", () => {
  test("takes a viewer's role on the space back", () => {
    const access = revoked(
      granted(founded, viewer, wholeSpace),
      viewer,
      wholeSpace,
    );

    expect(roleOf(access, viewer)).toBeUndefined();
    expect(canViewPrototype(access, prototypeId, viewer)).toBe(false);
  });

  test("leaves an owner's role in place", () => {
    const access = revoked(founded, owner, wholeSpace);

    expect(roleOf(access, owner)).toBe("owner");
  });

  test("takes a prototype share back", () => {
    const access = revoked(
      granted(founded, viewer, onePrototype),
      viewer,
      onePrototype,
    );

    expect(canViewPrototype(access, prototypeId, viewer)).toBe(false);
  });

  test("leaves prototype shares in place when it takes a space role back", () => {
    const shared = granted(
      granted(founded, viewer, onePrototype),
      viewer,
      wholeSpace,
    );

    const access = revoked(shared, viewer, wholeSpace);

    expect(canViewPrototype(access, prototypeId, viewer)).toBe(true);
    expect(canViewPrototype(access, otherPrototypeId, viewer)).toBe(false);
  });

  test("leaves a space role in place when it takes a prototype share back", () => {
    const shared = granted(
      granted(founded, viewer, onePrototype),
      viewer,
      wholeSpace,
    );

    const access = revoked(shared, viewer, onePrototype);

    expect(roleOf(access, viewer)).toBe("viewer");
  });
});
