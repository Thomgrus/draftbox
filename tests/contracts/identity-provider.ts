import { describe, expect, test } from "vitest";
import type { IdentityProvider } from "../../src/application/ports/driven.ts";
import { parseSignInTransaction } from "../../src/application/ports/sign-in.ts";
import { unwrap } from "../unwrap.ts";

// An identity provider, and what someone does at it with their browser.
export type SignInWorld = {
  readonly provider: IdentityProvider;
  // Someone proves, at the address a sign-in began with, that they are who
  // the provider knows under this e-mail address, if any, verified unless
  // told otherwise. Gives what their browser comes back with.
  readonly prove: (
    url: string,
    as: { readonly email?: string; readonly verified?: boolean },
  ) => Promise<URLSearchParams>;
  // Someone declines, at the address a sign-in began with. Gives what their
  // browser comes back with.
  readonly decline: (url: string) => Promise<URLSearchParams>;
};

const REFUSED = { ok: false, error: "sign-in-refused" };
const guest = "guest@example.com";

export function identityProviderContract(
  open: () => Promise<SignInWorld>,
): void {
  describe("IdentityProvider", () => {
    test("gives the e-mail address someone proved, for the browser that began", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await prove(url, { email: guest });

      expect(await provider.finish(back, transaction)).toEqual({
        ok: true,
        value: guest,
      });
    });

    test("gives the address as the application writes addresses", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await prove(url, { email: "Guest@Example.COM" });

      expect(await provider.finish(back, transaction)).toEqual({
        ok: true,
        value: guest,
      });
    });

    test("refuses an address the provider has not verified", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await prove(url, { email: guest, verified: false });

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses someone the provider knows no address of", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await prove(url, {});

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses what is no e-mail address", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await prove(url, { email: "guest" });

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses someone who declined", async () => {
      const { provider, decline } = await open();
      const { url, transaction } = await provider.begin("any");

      const back = await decline(url);

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses a proof brought back by another browser than the one that began", async () => {
      const { provider, prove } = await open();
      const mine = await provider.begin("any");
      const theirs = await provider.begin("any");

      const back = await prove(theirs.url, { email: guest });

      expect(mine.transaction).not.toBe(theirs.transaction);
      expect(await provider.finish(back, mine.transaction)).toEqual(REFUSED);
    });

    test("refuses a proof a second time", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");
      const back = await prove(url, { email: guest });
      await provider.finish(back, transaction);

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses a proof for a transaction that something was added to", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");
      const back = await prove(url, { email: guest });

      const finished = await provider.finish(
        back,
        unwrap(parseSignInTransaction(`${transaction}.more`)),
      );

      expect(finished).toEqual(REFUSED);
    });

    test("refuses a proof for a transaction that was altered", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");
      const back = await prove(url, { email: guest });
      const altered = `${transaction.startsWith("a") ? "b" : "a"}${transaction.slice(1)}`;

      const finished = await provider.finish(
        back,
        unwrap(parseSignInTransaction(altered)),
      );

      expect(finished).toEqual(REFUSED);
    });

    test.each([
      ["emptied", (back: URLSearchParams) => back.set("code", "")],
      ["twice", (back: URLSearchParams) => back.append("code", "x")],
    ])("refuses a proof that came back with its code %s", async (_, spoil) => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");
      const back = await prove(url, { email: guest });

      spoil(back);

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses a proof that came back without its code", async () => {
      const { provider, prove } = await open();
      const { url, transaction } = await provider.begin("any");
      const back = await prove(url, { email: guest });

      back.delete("code");

      expect(await provider.finish(back, transaction)).toEqual(REFUSED);
    });

    test("refuses a proof for a transaction it never began", async () => {
      const { provider, prove } = await open();
      const { url } = await provider.begin("any");
      const back = await prove(url, { email: guest });

      const finished = await provider.finish(
        back,
        unwrap(parseSignInTransaction("x")),
      );

      expect(finished).toEqual(REFUSED);
    });
  });
}
