import { httpApi } from "../adapters/http/api.ts";
import type { Authenticate } from "../adapters/http/authenticate.ts";
import { prototypeSite } from "../adapters/http/site.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { randomIds } from "../adapters/system/random-ids.ts";
import { createPrototype } from "../application/create-prototype.ts";
import { createSpace } from "../application/create-space.ts";
import { grantAccess } from "../application/grant-access.ts";
import { listMySpaces } from "../application/list-my-spaces.ts";
import { listSpacePrototypes } from "../application/list-space-prototypes.ts";
import type {
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../application/ports/driven.ts";
import { prepareVersion } from "../application/prepare-version.ts";
import { publishVersion } from "../application/publish-version.ts";
import { revokeAccess } from "../application/revoke-access.ts";
import { servePrototypeFile } from "../application/serve-prototype-file.ts";
import type { Email } from "../domain/email.ts";
import type { Config } from "./config.ts";

// The whole application, as a function from a request to its response: the
// JSON API at the installation's domain, and each prototype's site at its
// subdomain.
export function draftbox(
  config: Config,
  adapters: {
    readonly spaces: SpaceRepository;
    readonly access: SpaceAccessRepository;
    readonly prototypes: PrototypeRepository;
    readonly versions: PrototypeVersionRepository;
    readonly files: PrototypeFileStore;
    readonly authenticate: Authenticate;
    readonly report: (error: unknown) => void;
  },
): (request: Request) => Promise<Response> {
  const { authenticate, report } = adapters;
  const deps = {
    ...adapters,
    clock: systemClock,
    ids: randomIds,
    creators: { includes: (email: Email) => config.creators.has(email) },
  };
  const api = httpApi({
    authenticate,
    report,
    origin: `https://${config.domain}`,
    createSpace: createSpace(deps),
    listMySpaces: listMySpaces(deps),
    createPrototype: createPrototype(deps),
    listSpacePrototypes: listSpacePrototypes(deps),
    grantAccess: grantAccess(deps),
    revokeAccess: revokeAccess(deps),
    prepareVersion: prepareVersion(deps),
    publishVersion: publishVersion(deps),
  });
  const site = prototypeSite({
    authenticate,
    report,
    domain: config.domain,
    servePrototypeFile: servePrototypeFile(deps),
  });
  return (request) =>
    new URL(request.url).hostname === config.domain
      ? api(request)
      : site(request);
}
