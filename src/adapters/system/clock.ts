import type { Clock } from "../../application/ports/driven.ts";

export const systemClock: Clock = { now: () => new Date() };
