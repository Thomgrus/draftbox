import { describe, expect, test } from "vitest";
import {
  applicationHeaderValues,
  sourceOf,
} from "../../../src/adapters/http/secure-headers.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

describe("sourceOf", () => {
  test.each([
    [
      "a site by its origin",
      "https://agent.example/callback?x=1",
      "https://agent.example",
    ],
    [
      "a site at a port by its origin",
      "https://agent.example:8443/",
      "https://agent.example:8443",
    ],
    [
      "this computer at a port by its origin",
      "http://127.0.0.1:7777/callback",
      "http://127.0.0.1:7777",
    ],
    [
      "this computer by its name",
      "http://localhost:7777/callback",
      "http://localhost:7777",
    ],
    [
      "a site whose name would end the directive by its scheme",
      "https://a;script-src/",
      "https:",
    ],
    [
      "a site whose name would begin another policy by its scheme",
      "https://agent.example,b/",
      "https:",
    ],
    ["an address of IPv6 by its scheme", "http://[::1]:7777/callback", "http:"],
    [
      "an address of a scheme of its own by that scheme",
      "com.example.agent:/callback",
      "com.example.agent:",
    ],
    [
      "an address of a scheme that begins as http by that scheme",
      "httpx://agent.example/",
      "httpx:",
    ],
    [
      "an address of a scheme that ends as https by that scheme",
      "xhttps://agent.example/",
      "xhttps:",
    ],
  ])("names %s", (_, address, source) => {
    expect(sourceOf(address)).toBe(source);
  });
});

describe("applicationHeaderValues", () => {
  test("are what an answer of the application says, each by its name", async () => {
    const values = await applicationHeaderValues();

    expect(Object.fromEntries(values)).toEqual(APPLICATION_HEADERS);
  });
});
