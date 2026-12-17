import { randomBytes } from "node:crypto";

export const newSpaceSlug = (): string => randomBytes(6).toString("hex");
