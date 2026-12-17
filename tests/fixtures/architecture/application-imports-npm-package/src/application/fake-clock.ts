import { vi } from "vitest";

export const fakeClock = vi.fn((): Date => new Date());
