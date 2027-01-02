import { describe } from "vitest";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { accessProposalRepositoryContract } from "./access-proposal-repository.ts";
import { agentAllowanceRepositoryContract } from "./agent-allowance-repository.ts";
import { agentGrantRepositoryContract } from "./agent-grant-repository.ts";
import { passRepositoryContract } from "./pass-repository.ts";
import { previewRepositoryContract } from "./preview-repository.ts";
import { prototypeFileStoreContract } from "./prototype-file-store.ts";
import { prototypeRepositoryContract } from "./prototype-repository.ts";
import { prototypeSessionRepositoryContract } from "./prototype-session-repository.ts";
import { prototypeVersionRepositoryContract } from "./prototype-version-repository.ts";
import { publishingTicketRepositoryContract } from "./publishing-ticket-repository.ts";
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
  previewRepositoryContract(open);
  sessionRepositoryContract(open);
  prototypeSessionRepositoryContract(open);
  passRepositoryContract(open);
  prototypeFileStoreContract(open);
  // One whose clock stands still until it is set.
  async function timed() {
    const start = new Date("2026-03-01T12:00:00Z");
    let instant = start;
    const store = inMemoryStore({}, () => instant);
    return {
      store,
      repository: store.agentGrants,
      allow: store.allow,
      after(seconds: number) {
        instant = new Date(start.getTime() + seconds * 1000);
      },
      start,
    };
  }
  agentGrantRepositoryContract(timed);
  publishingTicketRepositoryContract(timed);
  accessProposalRepositoryContract(timed);
  agentAllowanceRepositoryContract(timed);
});
