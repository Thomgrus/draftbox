import { readAssets } from "../adapters/node/assets.ts";
import { listen } from "../adapters/node/server.ts";
import type { ListenSettings } from "../adapters/node/settings.ts";
import { oidcIdentityProvider } from "../adapters/oidc/identity-provider.ts";
import { openPostgres } from "../adapters/postgres/store.ts";
import { s3FileStore } from "../adapters/s3/file-store.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { sweep } from "../application/sweep.ts";
import type { Config, SweepConfig } from "./config.ts";
import { draftbox } from "./draftbox.ts";

// Where the files that the pages load are kept, next to the pages.
const ASSETS = new URL("../adapters/http/ui/assets/", import.meta.url);

// How long the identity provider has to answer, in seconds.
const PROVIDER_PATIENCE = 10;

// How long the database has to take a connection, in milliseconds.
const DATABASE_PATIENCE = 10_000;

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
  const assets = await readAssets(ASSETS);
  const identity = await oidcIdentityProvider(
    config.identity,
    PROVIDER_PATIENCE,
    report,
  );
  const postgres = openPostgres(config.database, DATABASE_PATIENCE, report);
  await postgres.ask();
  return {
    answer: draftbox(config, {
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      identity,
      assets,
      report,
    }),
    close: postgres.close,
  };
}

// One sweep of what an installation keeps, on its database and its
// storage. Resolves to what it removed, with the database let go of.
export async function sweepOnce(
  config: SweepConfig,
  report: (error: unknown) => void,
): Promise<{ readonly prototypes: number }> {
  const postgres = openPostgres(config.database, DATABASE_PATIENCE, report);
  try {
    return await sweep({
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      clock: systemClock,
    }).execute();
  } finally {
    await postgres.close();
  }
}

// The application of an installation, answering at the address of
// settings. Fails when assemble does, or when it cannot listen there.
export async function run(
  config: Config,
  settings: ListenSettings,
  options: {
    // How long a request under way has to finish once it stops, in
    // milliseconds.
    readonly grace: number;
    readonly report: (error: unknown) => void;
  },
): Promise<{
  // Lets the requests under way finish, then lets go of the database.
  // Asked again, waits for the same end.
  readonly stop: () => Promise<void>;
}> {
  const application = await assemble(config, options.report);
  const server = await listen(application.answer, settings, options).catch(
    async (error: unknown) => {
      // What stopped it from listening is what fails, whatever closing
      // does.
      await application.close().catch(options.report);
      throw error;
    },
  );
  let stopped: Promise<void> | undefined;
  return {
    stop() {
      stopped ??= server.stop().then(application.close);
      return stopped;
    },
  };
}
