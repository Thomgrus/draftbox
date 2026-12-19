import { describe, expect, test } from "vitest";
import {
  date,
  integer,
  StoredDataError,
  stored,
  text,
} from "../../../src/adapters/postgres/row.ts";

const createdAt = new Date("2026-01-01T00:00:00Z");
const row = { slug: "k3x9q2m7a1b4", number: 3, created_at: createdAt };

describe("reading a column", () => {
  test("hands over a text, an integer and a date column", () => {
    expect(text(row, "slug")).toBe("k3x9q2m7a1b4");
    expect(integer(row, "number")).toBe(3);
    expect(date(row, "created_at")).toBe(createdAt);
  });

  test("refuses a column of another type", () => {
    expect(() => text(row, "number")).toThrow(StoredDataError);
    expect(() => integer(row, "slug")).toThrow(StoredDataError);
    expect(() => date(row, "slug")).toThrow(StoredDataError);
  });

  test("refuses a column the row does not have", () => {
    expect(() => text(row, "name")).toThrow(StoredDataError);
    expect(() => integer(row, "name")).toThrow(StoredDataError);
    expect(() => date(row, "name")).toThrow(StoredDataError);
  });
});

describe("stored", () => {
  test("hands over a value the domain accepts", () => {
    expect(stored({ ok: true, value: "kept" })).toBe("kept");
  });

  test("refuses a value the domain rejects", () => {
    expect(() => stored({ ok: false, error: "invalid-email" })).toThrow(
      StoredDataError,
    );
  });
});
