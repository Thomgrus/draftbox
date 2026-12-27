import { expect, test, vi } from "vitest";
import { andThen, type Result } from "../../src/domain/result.ts";

test("goes on with a value, and answers what comes of it", async () => {
  const two: Result<number, "none"> = { ok: true, value: 2 };

  expect(
    await andThen(two, async (value) => ({ ok: true, value: value * 2 })),
  ).toEqual({ ok: true, value: 4 });
  expect(await andThen(two, async () => ({ ok: false, error: "odd" }))).toEqual(
    { ok: false, error: "odd" },
  );
});

test("stops at an error, and does nothing more", async () => {
  const none: Result<number, "none"> = { ok: false, error: "none" };
  const next = vi.fn(async () => ({ ok: true as const, value: 1 }));

  expect(await andThen(none, next)).toEqual({ ok: false, error: "none" });
  expect(next).not.toHaveBeenCalled();
});
