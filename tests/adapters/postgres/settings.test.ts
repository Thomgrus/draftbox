import { describe, expect, test } from "vitest";
import { parseDatabaseUrl } from "../../../src/adapters/postgres/settings.ts";

describe("parseDatabaseUrl", () => {
  test.each([
    "postgres://user:secret@db.example/draftbox",
    "postgresql://user:secret@db.example:5432/draftbox?sslmode=require",
  ])("takes %s", (url) => {
    expect(parseDatabaseUrl(url)).toEqual({ ok: true, value: url });
  });

  test("refuses to do without", () => {
    expect(parseDatabaseUrl(undefined)).toEqual({
      ok: false,
      error: "missing-database-url",
    });
  });

  test.each([
    "",
    "db.example/draftbox",
    "https://db.example/draftbox",
    "mysql://user:secret@db.example/draftbox",
  ])("refuses %j, which names no Postgres database", (url) => {
    expect(parseDatabaseUrl(url)).toEqual({
      ok: false,
      error: "invalid-database-url",
    });
  });
});
