import { describe, expect, test } from "vitest";
import { randomSessionTokens } from "../../src/adapters/system/session-tokens.ts";
import { openSession } from "../../src/application/open-session.ts";
import { resolveSession } from "../../src/application/resolve-session.ts";
import { beginSignIn, completeSignIn } from "../../src/application/sign-in.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryIdentityProvider } from "./in-memory-identity-provider.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const guest = "guest@example.com";
const owner = unwrap(parseEmail("owner@example.com"));
const REFUSED = { ok: false, error: "sign-in-refused" };

function setup() {
  const { provider, prove, decline } = inMemoryIdentityProvider();
  const deps = {
    ...inMemoryStore(),
    identity: provider,
    tokens: randomSessionTokens,
    clock: { now: () => new Date("2026-03-01T08:00:00Z") },
  };
  const resolve = resolveSession(deps);
  return {
    prove,
    decline,
    begin: beginSignIn(deps),
    complete: completeSignIn(deps),
    open: (email: typeof owner) => openSession(deps, email),
    deps,
    who: (token: Parameters<typeof resolve.execute>[0]["token"]) =>
      resolve.execute({ token }),
  };
}

describe("signing in", () => {
  test("opens a session for the e-mail address someone proved", async () => {
    const { begin, complete, prove, who } = setup();
    const { url, transaction } = await begin.execute({ account: "any" });
    const returned = await prove(url, { email: guest });

    const signedIn = await complete.execute({
      returned,
      transaction,
      presented: undefined,
    });

    expect(await who(unwrap(signedIn))).toBe(guest);
  });

  test("closes the session the browser presented, and opens another", async () => {
    const { begin, complete, prove, open, who } = setup();
    const presented = await open(owner);
    const elsewhere = await open(owner);
    const { url, transaction } = await begin.execute({ account: "any" });
    const returned = await prove(url, { email: guest });

    const signedIn = await complete.execute({
      returned,
      transaction,
      presented,
    });

    expect(await who(presented)).toBeUndefined();
    expect(await who(unwrap(signedIn))).toBe(guest);
    expect(await who(elsewhere)).toBe(owner);
  });

  test("leaves the presented session open when the sign-in is refused", async () => {
    const { begin, complete, decline, open, who } = setup();
    const presented = await open(owner);
    const { url, transaction } = await begin.execute({ account: "any" });
    const returned = await decline(url);

    const refused = await complete.execute({
      returned,
      transaction,
      presented,
    });

    expect(refused).toEqual(REFUSED);
    expect(await who(presented)).toBe(owner);
  });

  test("has closed the presented session when the new one fails to open", async () => {
    const { begin, prove, open, who, deps } = setup();
    const failure = new Error("storage is down");
    const complete = completeSignIn({
      ...deps,
      sessions: {
        ...deps.sessions,
        async insert() {
          throw failure;
        },
      },
    });
    const presented = await open(owner);
    const { url, transaction } = await begin.execute({ account: "any" });
    const returned = await prove(url, { email: guest });

    const failed = complete.execute({ returned, transaction, presented });

    await expect(failed).rejects.toBe(failure);
    expect(await who(presented)).toBeUndefined();
  });

  test("refuses what came back for another sign-in", async () => {
    const { begin, complete, prove } = setup();
    const mine = await begin.execute({ account: "any" });
    const theirs = await begin.execute({ account: "any" });
    const returned = await prove(theirs.url, { email: guest });

    const refused = await complete.execute({
      returned,
      transaction: mine.transaction,
      presented: undefined,
    });

    expect(refused).toEqual(REFUSED);
  });
});
