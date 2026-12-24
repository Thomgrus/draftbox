import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { assemble } from "../../src/composition/assembly.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { startProvider } from "../adapters/oidc/provider.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";
import { APP, environment, OWNER, PROTOTYPES } from "./installation.ts";

let world: Awaited<ReturnType<typeof startProvider>>;

beforeAll(async () => {
  world = await startProvider();
});

afterAll(() => world.stop());

const GUEST = "guest@example.com";
const PAGE = "<h1>Hero</h1>";
const BYTES = new TextEncoder().encode(PAGE);
const page = {
  path: "index.html",
  hash: createHash("sha256").update(BYTES).digest("hex"),
  size: BYTES.length,
};

// What a browser says when someone goes to an address.
const VISIT = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

// The name and value of the cookie an answer sets whose name starts so.
function kept(response: Response, name: string) {
  return (
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";", 1).join(""))
      .find((pair) => pair.startsWith(name)) ?? ""
  );
}

function to(response: Response) {
  return new URL(response.headers.get("location") ?? "", APP).href;
}

// The application of an installation that differs from the one of this
// run by different, and what it reported.
async function installation(different: Record<string, string> = {}) {
  const env = { ...(await environment(world.issuer)), ...different };
  const reported: unknown[] = [];
  const application = await assemble(unwrap(parseConfig(env)), (error) =>
    reported.push(error),
  );
  const ask = (url: string, headers: Record<string, string> = {}) =>
    application.answer(new Request(url, { headers }));
  // Signs in with the provider, from an answer that sends there, and
  // gives the answer that the application has for who comes back.
  async function prove(sent: Response, email: string, cookies: string[]) {
    const back = await world.prove(to(sent), { email });
    return ask(`${APP}/sign-in/callback?${back}`, {
      cookie: [kept(sent, "__Host-sign-in="), ...cookies].join("; "),
    });
  }
  // The Cookie header of a browser where someone signed in.
  async function signedIn(email: string) {
    const returned = await prove(await ask(`${APP}/sign-in`), email, []);
    return kept(returned, "__Host-session=");
  }
  async function call(
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    return application.answer(
      new Request(`${APP}${path}`, {
        method,
        headers: { cookie, origin: APP, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }
  return { ...application, reported, ask, prove, signedIn, call };
}

describe("assemble", () => {
  test("an owner signs in, publishes a prototype and shares it; the guest signs in on the way to it and reads it", async () => {
    const { reported, ask, prove, signedIn, call, close } =
      await installation();
    const owner = await signedIn(OWNER);
    const json = async (response: Promise<Response>) =>
      JSON.parse(await (await response).text());

    const space = await json(
      call(owner, "POST", "/api/spaces", { name: "Landing" }),
    );
    const prototype = await json(
      call(owner, "POST", `/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      }),
    );
    const versions = `/api/prototypes/${prototype.id}/versions`;
    const prepared = await json(
      call(owner, "POST", `${versions}/prepare`, { files: [page] }),
    );
    const { url, method, headers } = prepared.missing[0].upload;
    const sent = await fetch(url, { method, headers, body: BYTES });
    const published = await call(owner, "POST", versions, { files: [page] });
    const shared = await call(
      owner,
      "PUT",
      `/api/spaces/${space.slug}/viewers/${GUEST}`,
    );
    const visit = await ask(`https://${prototype.id}.${PROTOTYPES}/`, VISIT);
    const asked = await ask(to(visit));
    const returned = await prove(await ask(to(asked)), GUEST, [
      kept(asked, "__Host-pass-wanted="),
    ]);
    const back = await ask(to(returned), {
      ...VISIT,
      cookie: kept(visit, "__Host-pass-"),
    });
    const arrived = await ask(to(back), {
      cookie: kept(back, "__Host-prototype-session="),
    });
    await close();

    expect(sent.status).toBe(200);
    expect(published.status).toBe(200);
    expect(shared.status).toBe(204);
    expect(arrived.status).toBe(200);
    expect(await arrived.text()).toBe(PAGE);
    expect(reported).toEqual([]);
  });

  test("answers nothing more once it is closed, and tells why", async () => {
    const { reported, signedIn, call, close } = await installation();
    const owner = await signedIn(OWNER);

    await close();
    const response = await call(owner, "GET", "/api/spaces");

    expect(response.status).toBe(500);
    expect(reported).toEqual([expect.any(Error)]);
  });

  test("fails when the database does not answer", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;

    await expect(installation({ DATABASE_URL: nowhere })).rejects.toMatchObject(
      { code: "ECONNREFUSED", port: Number(new URL(nowhere).port) },
    );
  });

  test("fails when the identity provider does not answer", async () => {
    const nowhere = `https://127.0.0.1:${await freePort()}`;

    await expect(
      installation({ DRAFTBOX_OIDC_ISSUER: nowhere }),
    ).rejects.toMatchObject({ cause: { code: "ECONNREFUSED" } });
  });
});
