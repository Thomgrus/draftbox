import { describe } from "vitest";
import { inMemoryStore } from "../application/in-memory-store.ts";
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
});
