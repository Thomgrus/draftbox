import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, test } from "vitest";
import {
  authorizationEndpoints,
  type Exchange,
  exchangeOf,
} from "../../../src/adapters/http/authorization.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

const ORIGIN = "https://draftbox.example";

function anExchange(): Exchange {
  const incoming = new IncomingMessage(new Socket());
  return { incoming, outgoing: new ServerResponse(incoming) };
}

function setup(answer: (exchange: Exchange) => Promise<void> = async () => {}) {
  const handed: Exchange[] = [];
  const reported: unknown[] = [];
  const routed: string[] = [];
  const endpoints = authorizationEndpoints({
    authorizationServer: {
      async answer(exchange) {
        handed.push(exchange);
        await answer(exchange);
      },
    },
    report: (error) => reported.push(error),
    routed: (route) => routed.push(route),
  });
  const ask = (method: string, path: string, exchange?: Exchange) =>
    endpoints(new Request(`${ORIGIN}${path}`, { method }), exchange);
  return { ask, handed, reported, routed };
}

describe("exchangeOf", () => {
  test("is what a request came with, when it came with all of it", () => {
    const exchange = anExchange();

    expect(exchangeOf(exchange)).toEqual(exchange);
    expect(exchangeOf({ incoming: exchange.incoming })).toBeUndefined();
    expect(exchangeOf({ outgoing: exchange.outgoing })).toBeUndefined();
    expect(exchangeOf({})).toBeUndefined();
  });
});

describe("the addresses of the authorization server", () => {
  test.each([
    [
      "GET",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server",
    ],
    ["GET", "/oauth/authorize?client_id=c", "/oauth/authorize"],
    ["GET", "/oauth/authorize/u1", "/oauth/authorize/:uid"],
    ["POST", "/oauth/token", "/oauth/token"],
  ])(
    "hand a %s of %s to the server with its exchange, under the name of its route",
    async (method, path, route) => {
      const { ask, handed, routed } = setup();
      const exchange = anExchange();

      const response = await ask(method, path, exchange);

      expect(handed).toEqual([exchange]);
      expect(handed[0]?.incoming).toBe(exchange.incoming);
      expect({ ...exchange.outgoing.getHeaders() }).toEqual(
        APPLICATION_HEADERS,
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("");
      expect(routed).toEqual([route]);
    },
  );

  test.each([
    ["GET", "/oauth/token"],
    ["POST", "/oauth/authorize"],
    ["POST", "/oauth/authorize/u1"],
    ["GET", "/oauth/authorize/u1/more"],
    ["GET", "/oauth/jwks"],
    ["POST", "/oauth/reg"],
  ])("answer nothing to a %s of %s", async (method, path) => {
    const { ask, handed } = setup();

    const response = await ask(method, path, anExchange());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(Object.fromEntries(response.headers)).toMatchObject(
      APPLICATION_HEADERS,
    );
    expect(handed).toEqual([]);
  });

  test("answer a request that no server of Node took that they cannot", async () => {
    const { ask, handed } = setup();

    const response = await ask("POST", "/oauth/token");

    expect(response.status).toBe(501);
    expect(await response.text()).toBe("");
    expect(Object.fromEntries(response.headers)).toMatchObject(
      APPLICATION_HEADERS,
    );
    expect(handed).toEqual([]);
  });

  test("report what the server throws, and answer with no detail", async () => {
    const failure = new Error("secret");
    const { ask, reported } = setup(() => Promise.reject(failure));

    const response = await ask("POST", "/oauth/token", anExchange());

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(reported).toEqual([failure]);
  });
});
