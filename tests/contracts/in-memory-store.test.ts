import { describe } from "vitest";
import { inMemoryAgentGrants } from "../application/in-memory-agent-grants.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { agentGrantRepositoryContract } from "./agent-grant-repository.ts";
import { passRepositoryContract } from "./pass-repository.ts";
import { prototypeFileStoreContract } from "./prototype-file-store.ts";
import { prototypeRepositoryContract } from "./prototype-repository.ts";
import { prototypeSessionRepositoryContract } from "./prototype-session-repository.ts";
import { prototypeVersionRepositoryContract } from "./prototype-version-repository.ts";
import { sessionRepositoryContract } from "./session-repository.ts";
import { spaceAccessRepositoryContract } from "./space-access-repository.ts";
import { spaceRepositoryContract } from "./space-repository.ts";

// The use case tests rely on this store, so it honors the same contracts as
// the real one.
describe("in-memory store", () => {
  const open = async () => inMemoryStore();
  spaceRepositoryContract(open);
  spaceAccessRepositoryContract(open);
  prototypeRepositoryContract(open);
  prototypeVersionRepositoryContract(open);
  sessionRepositoryContract(open);
  prototypeSessionRepositoryContract(open);
  passRepositoryContract(open);
  prototypeFileStoreContract(open);
  agentGrantRepositoryContract(async () => {
    const start = new Date("2026-03-01T12:00:00Z");
    let instant = start;
    return {
      ...inMemoryAgentGrants(() => instant),
      after(seconds) {
        instant = new Date(start.getTime() + seconds * 1000);
      },
      start,
    };
  });
});
