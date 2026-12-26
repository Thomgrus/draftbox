import { Hono } from "hono";
import { expect, test } from "vitest";
import { telling } from "../../../src/adapters/http/routed.ts";

// An application that tells its routes, with one that fails.
function application() {
  const told: string[] = [];
  const app = new Hono().basePath("/base");
  app.use(telling((route) => told.push(route)));
  app.onError((_, c) => c.body(null, 500));
  app.get("/items/:id", (c) => c.body(null, 204));
  app.get("/failing/:id", () => {
    throw new Error("fails");
  });
  return { told, app };
}

test.each([
  ["GET", "/base/items/7", 204, "/base/items/:id"],
  ["HEAD", "/base/items/7", 204, "/base/items/:id"],
  ["GET", "/base/failing/7", 500, "/base/failing/:id"],
])(
  "tells of %s %s, answered %i, the route %s",
  async (method, path, status, route) => {
    const { told, app } = application();

    const response = await app.fetch(
      new Request(`https://app.example${path}`, { method }),
    );

    expect(response.status).toBe(status);
    expect(told).toEqual([route]);
  },
);

test("tells no one when no one is to be told", async () => {
  const app = new Hono();
  app.use(telling(undefined, "/*"));
  app.get("/", (c) => c.body(null, 204));

  const response = await app.fetch(new Request("https://app.example/"));

  expect(response.status).toBe(204);
});
