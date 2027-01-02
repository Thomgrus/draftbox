import { describe, expect, test } from "vitest";
import {
  type AccessTarget,
  canManageSpace,
  canViewPrototype,
  foundSpaceAccess,
  grant,
  isFirstAtItsDomain,
  isMember,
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

describe("isMember", () => {
  test("counts the owner and the viewers of the space", () => {
    const access = granted(founded, viewer, wholeSpace);

    expect(isMember(access, owner)).toBe(true);
    expect(isMember(access, viewer)).toBe(true);
  });

  test("leaves out someone who was only shared one prototype", () => {
    const access = granted(founded, viewer, onePrototype);

    expect(isMember(access, viewer)).toBe(false);
    expect(isMember(access, outsider)).toBe(false);
  });
});

describe("isFirstAtItsDomain", () => {
  const stranger = unwrap(parseEmail("stranger@example.org"));
  const another = unwrap(parseEmail("another@example.org"));

  test("knows the domains of the owner, of who views the space and of who views a prototype of it", () => {
    expect(isFirstAtItsDomain(founded, viewer)).toBe(false);
    expect(isFirstAtItsDomain(founded, stranger)).toBe(true);
    for (const target of [wholeSpace, onePrototype]) {
      const access = granted(founded, another, target);
      expect(isFirstAtItsDomain(access, stranger)).toBe(false);
    }
  });

  test("takes a domain whole: neither one above it nor one that ends alike is the same", () => {
    for (const input of ["a@mail.example.com", "a@an-example.com"]) {
      expect(isFirstAtItsDomain(founded, unwrap(parseEmail(input)))).toBe(true);
    }
  });
});

describe("canManageSpace", () => {
  test("lets the owner manage the space, not a viewer or an outsider", () => {
    const access = granted(founded, viewer, wholeSpace);

    expect(canManageSpace(access, owner)).toBe(true);
    expect(canManageSpace(access, viewer)).toBe(false);
    expect(canManageSpace(access, outsider)).toBe(false);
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

  test.each([
    ["the space", wholeSpace],
    ["a prototype", onePrototype],
  ])("changes nothing when the owner is granted %s", (_, target) => {
    const access = granted(founded, owner, target);

    expect(roleOf(access, owner)).toBe("owner");
    expect(access).toBe(founded);
  });
});

// 499 viewers of the space and one share of a prototype: 500 grants.
function full(): SpaceAccess {
  const viewers = Array.from({ length: 499 }, (_, index) =>
    unwrap(parseEmail(`viewer${index}@example.com`)),
  );
  return granted(
    viewers.reduce(
      (access, email) => granted(access, email, wholeSpace),
      founded,
    ),
    viewer,
    onePrototype,
  );
}

describe("grant, on a space that holds 500 grants", () => {
  test.each([
    ["the space", wholeSpace],
    ["a prototype", onePrototype],
    [
      "another prototype",
      { scope: "prototype", prototypeId: otherPrototypeId },
    ],
  ] as const)("refuses a new grant on %s", (_, target) => {
    expect(grant(full(), owner, outsider, target)).toEqual({
      ok: false,
      error: "too-many-grants",
    });
  });

  test("changes nothing when the grant is already held", () => {
    const access = full();

    expect(granted(access, viewer, onePrototype)).toBe(access);
  });

  test("changes nothing when there is nothing to take back", () => {
    const access = full();

    expect(revoked(access, viewer, wholeSpace)).toBe(access);
    expect(revoked(access, outsider, onePrototype)).toBe(access);
  });

  test("grants again once a grant is revoked", () => {
    const access = revoked(full(), viewer, onePrototype);

    expect(roleOf(granted(access, outsider, wholeSpace), outsider)).toBe(
      "viewer",
    );
  });

  test("still refuses an actor who is not the owner as such", () => {
    expect(grant(full(), outsider, outsider, wholeSpace)).toEqual({
      ok: false,
      error: "not-owner",
    });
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

  test("leaves the owner's role in place", () => {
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
