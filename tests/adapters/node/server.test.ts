import { writeFile } from "node:fs/promises";
import { request as clearRequest } from "node:http";
import { Agent, request as encryptedRequest } from "node:https";
import { connect, Server } from "node:net";
import { join } from "node:path";
import { generate } from "selfsigned";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { listen } from "../../../src/adapters/node/server.ts";
import { freePort, temporaryDirectory } from "../../run-resources.ts";

const HOST = "127.0.0.1";
const GRACE = 200;

type Answer = Parameters<typeof listen>[0];

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const quiet = { grace: GRACE, report: () => {} };

async function serving(answer: Answer, grace = GRACE) {
  const port = await freePort();
  const reported: unknown[] = [];
  const { stop } = await listen(
    answer,
    { host: HOST, port },
    { grace, report: (error) => reported.push(error) },
  );
  stops.push(stop);
  return { port, stop, reported };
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

// What comes back for the bytes a client sends, whatever they are.
function raw(port: number, bytes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, HOST, () => socket.end(bytes));
    let got = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      got += chunk;
    });
    socket.on("end", () => resolve(got));
    socket.on("error", reject);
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

  test("sends what was written on the exchange of a request, and nothing of the response that came with it", async () => {
    const { port, reported } = await serving(async (_, { outgoing }) => {
      outgoing.statusCode = 202;
      outgoing.end("written");
      return new Response("returned", { status: 500 });
    });

    const answer = await ask(port);

    expect(answer).toEqual({ status: 202, body: "written" });
    expect(reported).toEqual([]);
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
    const { stop } = await listen(echo, { host: HOST, port, tls }, quiet);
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
      listen(echo, { host: HOST, port: await freePort(), tls }, quiet),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("fails when something already listens at its address", async () => {
    const { port } = await serving(echo);

    await expect(
      listen(echo, { host: HOST, port }, quiet),
    ).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  test("takes no new request once it has stopped", async () => {
    const { port, stop } = await serving(echo);

    await stop();

    await expect(ask(port)).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  test("lets a request under way finish when it stops, without waiting for its client to let go of the connection", async () => {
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
    const before = performance.now();
    await stopped;
    expect(performance.now() - before).toBeLessThan(1_000);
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
    const before = performance.now();

    await stop();

    // A timer may fire a hair early.
    expect(performance.now() - before).toBeGreaterThanOrEqual(45);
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
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  test("reports an answer that fails and answers with an error", async () => {
    const failure = new Error("no answer");
    const { port, reported } = await serving(() => Promise.reject(failure));

    const answer = await ask(port);

    expect(answer).toEqual({ status: 500, body: "" });
    expect(reported).toEqual([failure]);
  });

  test("refuses a request that names a whole address in place of a path", async () => {
    const { port, reported } = await serving(echo);

    const answer = await raw(
      port,
      "GET http://other.example/here HTTP/1.1\r\nHost: draftbox.example\r\n" +
        "Connection: close\r\n\r\n",
    );

    expect(answer.split("\r\n", 1)).toEqual(["HTTP/1.1 400 Bad Request"]);
    expect(reported).toEqual([]);
  });

  test("refuses a request it cannot read, and reports nothing", async () => {
    const { port, reported } = await serving(echo);

    const answer = await raw(port, "GET /here HTTP/1.0\r\n\r\n");

    expect(answer.split("\r\n", 1)).toEqual(["HTTP/1.1 400 Bad Request"]);
    expect(reported).toEqual([]);
  });

  test("does not wait for the client it refused when it stops", async () => {
    const { port, stop } = await serving(echo, 60_000);
    const head = "GET http://other.example/here HTTP/1.1\r\n";
    const socket = connect(port, HOST);
    onTestFinished(() => void socket.destroy());
    socket.write(head);
    // Long enough for the server to have begun reading the request.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const refused = new Promise<void>((resolve) => {
      socket.once("data", () => resolve());
    });

    const stopped = stop().then(() => "stopped");
    socket.write("Host: draftbox.example\r\n\r\n");
    await refused;
    const held = new Promise((resolve) => setTimeout(resolve, 1_000, "held"));

    expect(await Promise.race([stopped, held])).toBe("stopped");
  });

  test("reports a connection it fails to take, and goes on", async () => {
    const listened = vi.spyOn(Server.prototype, "listen");
    const { port, reported } = await serving(echo);
    const server = listened.mock.contexts.at(-1);
    if (!(server instanceof Server)) throw new Error("nothing listened");
    const failure = new Error("too many open files");

    // What node does when it cannot take a connection.
    server.emit("error", failure);
    server.emit("error", failure);

    expect(reported).toEqual([failure, failure]);
    expect((await ask(port)).status).toBe(203);
  });

  test("gives a request that another can be built from, as a router does", async () => {
    const { port, reported } = await serving(
      async (request) => new Response(new Request(request).url),
    );

    const answer = await raw(
      port,
      "DELETE /here HTTP/1.1\r\nHost: draftbox.example\r\nConnection: close\r\n\r\n",
    );

    expect(answer.split("\r\n", 1)).toEqual(["HTTP/1.1 200 OK"]);
    expect(answer).toContain("http://draftbox.example/here");
    expect(reported).toEqual([]);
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
    const before = performance.now();

    await stop();

    expect(performance.now() - before).toBeLessThan(1_000);
    agent.destroy();
  });
});
