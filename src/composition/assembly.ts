import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { gotenbergCamera } from "../adapters/gotenberg/camera.ts";
import type { Routed } from "../adapters/http/routed.ts";
import { shownSite } from "../adapters/http/shown-site.ts";
import { readAssets } from "../adapters/node/assets.ts";
import { listen } from "../adapters/node/server.ts";
import type { ListenSettings } from "../adapters/node/settings.ts";
import { listenTowards } from "../adapters/node/towards.ts";
import { oidcIdentityProvider } from "../adapters/oidc/identity-provider.ts";
import { openPostgres } from "../adapters/postgres/store.ts";
import { s3FileStore } from "../adapters/s3/file-store.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { systemStopwatch } from "../adapters/system/stopwatch.ts";
import type { SecurityJournal } from "../application/ports/driven.ts";
import type { Sweep, TakePreviews } from "../application/ports/driving.ts";
import { sweep } from "../application/sweep.ts";
import { takePreviews } from "../application/take-previews.ts";
import { agentAuthorization } from "./agents.ts";
import type { CaptureConfig, Config, SweepConfig } from "./config.ts";
import { draftbox } from "./draftbox.ts";

// Where the files that the pages load are kept, next to the pages.
const ASSETS = new URL("../adapters/http/ui/assets/", import.meta.url);

// How long the identity provider has to answer, in seconds.
const PROVIDER_PATIENCE = 10;

// How long the database has to take a connection, in milliseconds.
const DATABASE_PATIENCE = 10_000;

// How long the storage has to start its answer, in milliseconds.
const STORAGE_PATIENCE = 10_000;

// How long the camera has to take a connection, in milliseconds.
const CAMERA_PATIENCE = 10_000;

// How long a shot may take, in milliseconds: twice what Gotenberg gives
// itself unless told otherwise, so that it is the one that gives up.
const SHOT_PATIENCE = 60_000;

// How long the database has to answer whether the instance can serve, in
// milliseconds: half the second that Kubernetes waits for a probe by
// default, so that it hears a no rather than nothing.
const READINESS_PATIENCE = 500;

// What the application tells of itself while it runs.
type Told = {
  // Told of what goes wrong once the application answers. Never throws.
  readonly report: (error: unknown) => void;
  readonly journal: SecurityJournal;
  // Told the route of each request, for its telemetry.
  readonly routed?: Routed | undefined;
};

// The application on what an installation runs it with: its database, its
// storage and its identity provider. Fails when the identity provider or
// the database does not answer, so that an installation that cannot work
// does not start. The storage is first asked when a file is.
export async function assemble(
  config: Config,
  told: Told,
): Promise<{
  readonly answer: ReturnType<typeof draftbox>;
  // From then on, the application says that it cannot serve, so that what
  // routes requests to it stops, and goes on answering them.
  readonly withdraw: () => void;
  // Lets go of the database. Nothing is answered after it.
  readonly close: () => Promise<void>;
}> {
  const { report, journal } = told;
  // Before the database, which would have a connection to let go of.
  const assets = await readAssets(ASSETS);
  const identity = await oidcIdentityProvider(
    config.identity,
    PROVIDER_PATIENCE,
    report,
  );
  const postgres = openPostgres(config.database, DATABASE_PATIENCE, report);
  await postgres.ask();
  const authorizationServer = await agentAuthorization(
    config.origin,
    postgres,
    { report, journal },
  );
  let withdrawn = false;
  // Nearly every request reads the database, a session to begin with. The
  // storage and the identity provider serve a part of the application
  // only, the files of the prototypes and signing in: the rest goes on
  // without them, and every instance would say no at once when they are
  // down.
  async function ready(): Promise<boolean> {
    if (withdrawn) return false;
    const answered = postgres.ask().then(
      () => true,
      (error: unknown) => {
        report(error);
        return false;
      },
    );
    const late = once(AbortSignal.timeout(READINESS_PATIENCE), "abort");
    // Only the database says yes: the end of its patience says no.
    return (await Promise.race([answered, late])) === true;
  }
  return {
    answer: draftbox(config, {
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      identity,
      authorizationServer,
      ...told,
      assets,
      ready,
    }),
    withdraw() {
      withdrawn = true;
    },
    close: postgres.close,
  };
}

// One sweep of what an installation keeps, on its database and its
// storage. Resolves to what it removed and what the storage failed with,
// with the database let go of.
export async function sweepOnce(
  config: SweepConfig,
  report: (error: unknown) => void,
): ReturnType<Sweep["execute"]> {
  const postgres = openPostgres(config.database, DATABASE_PATIENCE, report);
  try {
    return await sweep({
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      clock: systemClock,
      stopwatch: systemStopwatch,
    }).execute();
  } finally {
    await postgres.close();
  }
}

// The lock of the database that one run takes pictures under at a time.
const CAPTURE_LOCK = 0x6472_6167;

// The pictures that one run takes of what an installation keeps, with the
// camera it has. Resolves to what came of it, with the database let go of,
// and to undefined when another run is at it. Each shot has an address of
// its own, which answers for that one version and for as long as the shot
// lasts. The camera reaches every port of this machine, so a page could look
// for what another run shows: one run at a time leaves it nothing to find.
export async function captureOnce(
  config: CaptureConfig,
  report: (error: unknown) => void,
): Promise<Awaited<ReturnType<TakePreviews["execute"]>> | undefined> {
  const postgres = openPostgres(config.database, DATABASE_PATIENCE, report);
  const camera = new URL(config.camera);
  try {
    const { execute } = takePreviews({
      ...postgres.store,
      files: s3FileStore(config.storage, STORAGE_PATIENCE),
      camera: gotenbergCamera(config.camera, SHOT_PATIENCE, (site) =>
        listenTowards(camera, CAMERA_PATIENCE, shownSite(site), {
          // Nobody waits for the rest once the picture is taken.
          grace: 0,
          report,
        }),
      ),
      stopwatch: systemStopwatch,
    });
    return await postgres.alone(CAPTURE_LOCK, execute);
  } finally {
    await postgres.close();
  }
}

// The application of an installation, answering at the address of
// settings. Fails when assemble does, or when it cannot listen there.
export async function run(
  config: Config,
  settings: ListenSettings,
  options: Told & {
    // How long it goes on answering once it stops, while it says that it
    // cannot serve, in milliseconds: what routes requests to it takes
    // that long to stop.
    readonly drain: number;
    // How long a request under way has to finish once it takes no more,
    // in milliseconds.
    readonly grace: number;
  },
): Promise<{
  // Says that it cannot serve, takes no more request once the drain is
  // over, lets those under way finish, then lets go of the database.
  // Asked again, waits for the same end.
  readonly stop: () => Promise<void>;
}> {
  const application = await assemble(config, options);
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
      application.withdraw();
      stopped ??= delay(options.drain)
        .then(server.stop)
        .then(application.close);
      return stopped;
    },
  };
}
