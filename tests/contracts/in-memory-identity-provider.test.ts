import { describe } from "vitest";
import { inMemoryIdentityProvider } from "../application/in-memory-identity-provider.ts";
import { identityProviderContract } from "./identity-provider.ts";

// The use case tests rely on this provider, so it honors the same contract
// as the real one.
describe("in-memory identity provider", () => {
  identityProviderContract(async () => inMemoryIdentityProvider());
});
