import { writeFile } from "node:fs/promises";
import { request as clearRequest } from "node:http";
import { Agent, request as encryptedRequest } from "node:https";
import { join } from "node:path";
import { generate } from "selfsigned";
import { afterEach, describe, expect, test } from "vitest";
import { listen } from "../../../src/adapters/node/server.ts";
import { freePort, temporaryDirectory } from "../../run-resources.ts";

const HOST = "127.0.0.1";
const GRACE = 200;

type Answer = (request: Request) => Promise<Response>;

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

async function serving(answer: Answer, grace = GRACE) {
  const port = await freePort();
  const { stop } = await listen(answer, { host: HOST, port }, grace);
  stops.push(stop);
  return { port, stop };
}

// What a client that speaks in the clear gets, as node sends it: fetch
// would hide how many lines a header came in.
function ask(
  port: number,
  headers: Record<string, string | string[]> = {},
  agent?: Agent,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const send = agent === undefined ? clearRequest : encryptedRequest;
    send({ host: HOST, port, path: "/here?x=1", headers, agent }, (answer) => {
      let body = "";
      answer.setEncoding("utf8");
      answer.on("data", (chunk) => {
        body += chunk;
      });
      answer.on("end", () => resolve({ status: answer.statusCode ?? 0, body }));
      answer.on("error", reject);
    })
      .on("error", reject)
      .end();
  });
}

const echo: Answer = async (request) =>
  new Response(
    JSON.stringify({ url: request.url, cookie: request.headers.get("cookie") }),
    { status: 203 },
  );

describe("the server", () => {
  test("answers a request as the application says, at the address the request names", async () => {
    const { port } = await serving(echo);

    const answer = await ask(port, { host: "hero.prototypes.example:8443" });

    expect(answer.status).toBe(203);
    expect(JSON.parse(answer.body)).toEqual({
      url: "http://hero.prototypes.example:8443/here?x=1",
      cookie: null,
    });
  });

  test("hands over the cookies of a request that sends them on several lines", async () => {
    const { port } = await serving(echo);

    const answer = await ask(port, { cookie: ["a=1", "b=2"] });

    expect(JSON.parse(answer.body).cookie).toBe("a=1; b=2");
  });

  test("speaks over an encrypted connection with the certificate it is given", async () => {
    const made = await generate([{ name: "commonName", value: HOST }], {
      keySize: 2048,
      extensions: [
        { name: "subjectAltName", altNames: [{ type: 7, ip: HOST }] },
      ],
    });
    const directory = await temporaryDirectory("draftbox-node-");
    const tls = {
      cert: join(directory, "cert.pem"),
      key: join(directory, "key.pem"),
    };
    await writeFile(tls.cert, made.cert);
    await writeFile(tls.key, made.private);
    const port = await freePort();
    const { stop } = await listen(echo, { host: HOST, port, tls }, GRACE);
    stops.push(stop);

    const answer = await ask(port, {}, new Agent({ ca: made.cert }));

    expect(JSON.parse(answer.body).url).toBe(
      `https://${HOST}:${port}/here?x=1`,
    );
  });

  test("fails when it cannot read its certificate", async () => {
    const directory = await temporaryDirectory("draftbox-node-");
    const tls = {
      cert: join(directory, "cert.pem"),
      key: join(directory, "key.pem"),
    };

    await expect(
      listen(echo, { host: HOST, port: await freePort(), tls }, GRACE),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("fails when something already listens at its address", async () => {
    const { port } = await serving(echo);

    await expect(
      listen(echo, { host: HOST, port }, GRACE),
    ).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  test("takes no new request once it has stopped", async () => {
    const { port, stop } = await serving(echo);

    await stop();

    await expect(ask(port)).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  test("lets a request under way finish when it stops", async () => {
    let finish = (): void => {};
    let began = (): void => {};
    const under = new Promise<void>((resolve) => {
      began = resolve;
    });
    const { port, stop } = await serving(
      () =>
        new Promise<Response>((resolve) => {
          began();
          finish = () => resolve(new Response("done"));
        }),
      60_000,
    );
    const asked = ask(port);
    await under;

    const stopped = stop();
    finish();

    expect((await asked).body).toBe("done");
    const before = Date.now();
    await stopped;
    expect(Date.now() - before).toBeLessThan(1_000);
  });

  test("cuts off a request that has not finished when its time is up", async () => {
    let began = (): void => {};
    const under = new Promise<void>((resolve) => {
      began = resolve;
    });
    const { port, stop } = await serving(() => {
      began();
      return new Promise<Response>(() => {});
    }, 50);
    const asked = ask(port);
    await under;
    const before = Date.now();

    await stop();

    expect(Date.now() - before).toBeGreaterThanOrEqual(50);
    await expect(asked).rejects.toMatchObject({ code: "ECONNRESET" });
  });

  test("keeps a connection open for the next request of its client", async () => {
    const { port } = await serving(echo);
    const { Agent: ClearAgent } = await import("node:http");
    const agent = new ClearAgent({ keepAlive: true, maxSockets: 1 });
    const again = () =>
      new Promise<boolean>((resolve, reject) => {
        const sent = clearRequest({ host: HOST, port, agent }, (answer) => {
          answer.resume();
          answer.on("end", () => resolve(sent.reusedSocket));
        });
        sent.on("error", reject).end();
      });

    await again();
    // Past the turn in which a server that stops would close it.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await again()).toBe(true);
    agent.destroy();
  });

  test("leaves nothing waiting once it has stopped", async () => {
    const { stop } = await serving(echo, 60_000);
    const timers = () =>
      process.getActiveResourcesInfo().filter((kind) => kind === "Timeout")
        .length;
    const before = timers();

    await stop();

    expect(timers()).toBe(before);
  });

  test("does not wait for a connection that a client keeps open for nothing", async () => {
    const { port, stop } = await serving(echo, 60_000);
    const { Agent: ClearAgent } = await import("node:http");
    const agent = new ClearAgent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      clearRequest({ host: HOST, port, agent }, (answer) => {
        answer.resume();
        answer.on("end", resolve);
      })
        .on("error", reject)
        .end();
    });
    const before = Date.now();

    await stop();

    expect(Date.now() - before).toBeLessThan(5_000);
    agent.destroy();
  });
});
