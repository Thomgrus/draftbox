import { randomUUID } from "node:crypto";

export const newDraftId = (): string => randomUUID();
