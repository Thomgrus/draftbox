import { oidcIdentityProvider } from "../adapters/oidc/identity-provider.ts";
import { openPostgres } from "../adapters/postgres/store.ts";
import { s3FileStore } from "../adapters/s3/file-store.ts";
import type { Config } from "./config.ts";
import { draftbox } from "./draftbox.ts";

// How long the identity provider has to answer, in seconds.
const PROVIDER_PATIENCE = 10;

// How long the storage has to start its answer, in milliseconds.
const STORAGE_PATIENCE = 10_000;

// The application on what an installation runs it with: its database, its
// storage and its identity provider. Fails when the identity provider or
// the database does not answer, so that an installation that cannot work
// does not start. The storage is first asked when a file is.
export async function assemble(
  config: Config,
  // Told of what goes wrong once the application answers. Never throws.
  report: (error: unknown) => void,
): Promise<{
  readonly answer: (request: Request) => Promise<Response>;
  // Lets go of the database. Nothing is answered after it.
  readonly close: () => Promise<void>;
}> {
  // Before the database, which would have a connection to let go of.
  const identity = await oidcIdentityProvider(
    config.identity,
    PROVIDER_PATIENCE,
    report,
  );
  const postgres = openPostgres(config.database, report);
  await postgres.ask();
  return {
    answer: draftbox(config, {
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      identity,
      report,
    }),
    close: postgres.close,
  };
}
