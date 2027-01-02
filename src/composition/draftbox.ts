import { setTimeout as wait } from "node:timers/promises";
import { httpApp } from "../adapters/http/app.ts";
import type { Routed } from "../adapters/http/routed.ts";
import { uploadSource } from "../adapters/s3/browser-uploads.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { randomIds } from "../adapters/system/random-ids.ts";
import {
  randomPassTickets,
  randomPassVerifiers,
  randomProposalNumbers,
  randomPrototypeSessionTokens,
  randomPublishingTickets,
  randomSessionTokens,
} from "../adapters/system/session-tokens.ts";
import {
  confirmProposal,
  proposeAccess,
  refuseProposal,
  viewProposal,
} from "../application/access-proposal.ts";
import { canCreateSpace } from "../application/can-create-space.ts";
import { closeSession } from "../application/close-session.ts";
import { createPrototype } from "../application/create-prototype.ts";
import { createSpace } from "../application/create-space.ts";
import { deletePrototype } from "../application/delete-prototype.ts";
import { deleteSpace } from "../application/delete-space.ts";
import { explainVisit } from "../application/explain-visit.ts";
import { grantAccess } from "../application/grant-access.ts";
import { listAllowedAgents } from "../application/list-allowed-agents.ts";
import { listMySpaces } from "../application/list-my-spaces.ts";
import { listSpaceAccess } from "../application/list-space-access.ts";
import { listSpaces } from "../application/list-spaces.ts";
import { listSpacesSharedWithMe } from "../application/list-spaces-shared-with-me.ts";
import { makePrivate, makePublic } from "../application/open-prototype.ts";
import { beginPass, issuePass, redeemPass } from "../application/pass.ts";
import type {
  AccessProposalRepository,
  AgentAllowanceRepository,
  AgentGrantRepository,
  IdentityProvider,
  PassRepository,
  PreviewRepository,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeSessionRepository,
  PrototypeVersionRepository,
  PublishingTicketRepository,
  SecurityJournal,
  SessionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../application/ports/driven.ts";
import { prepareVersion } from "../application/prepare-version.ts";
import { publishTexts } from "../application/publish-texts.ts";
import { publishVersion } from "../application/publish-version.ts";
import {
  issuePublishingTicket,
  resolvePublishingTicket,
} from "../application/publishing-ticket.ts";
import { renameSpace } from "../application/rename-space.ts";
import {
  resolvePrototypeSession,
  resolveSession,
} from "../application/resolve-session.ts";
import { revokeAccess } from "../application/revoke-access.ts";
import { revokeAgent } from "../application/revoke-agent.ts";
import { servePrototypeFile } from "../application/serve-prototype-file.ts";
import { showPreview } from "../application/show-preview.ts";
import { beginSignIn, completeSignIn } from "../application/sign-in.ts";
import { spendAllowance } from "../application/spend-allowance.ts";
import { standingOf } from "../application/standing-of.ts";
import {
  viewPrototype,
  viewPrototypeVersions,
} from "../application/view-prototype.ts";
import { viewOwnedSpace, viewSpace } from "../application/view-space.ts";
import type { Email } from "../domain/email.ts";
import { agentTools } from "./agents.ts";
import type { Config } from "./config.ts";

// The whole application, as a function from a request to its response.
export function draftbox(
  config: Config,
  adapters: {
    readonly spaces: SpaceRepository;
    readonly access: SpaceAccessRepository;
    readonly prototypes: PrototypeRepository;
    readonly versions: PrototypeVersionRepository;
    readonly previews: PreviewRepository;
    readonly files: PrototypeFileStore;
    readonly sessions: SessionRepository;
    readonly prototypeSessions: PrototypeSessionRepository;
    readonly passes: PassRepository;
    readonly agentGrants: AgentGrantRepository;
    readonly publishingTickets: PublishingTicketRepository;
    readonly accessProposals: AccessProposalRepository;
    readonly agentAllowances: AgentAllowanceRepository;
    readonly identity: IdentityProvider;
    // What gives an agent its tokens.
    readonly authorizationServer: Parameters<
      typeof httpApp
    >[0]["authorizationServer"] &
      Pick<Parameters<typeof agentTools>[1], "given">;
    // The files the pages load and the script that publishes a folder,
    // each under its name.
    readonly assets: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
    readonly report: (error: unknown) => void;
    readonly journal: SecurityJournal;
    // Whether the instance can serve requests now. Never rejects.
    readonly ready: () => Promise<boolean>;
    // Told the route of each request, for its telemetry.
    readonly routed?: Routed | undefined;
  },
): ReturnType<typeof httpApp> {
  const deps = {
    ...adapters,
    clock: systemClock,
    ids: randomIds,
    tokens: randomSessionTokens,
    prototypeTokens: randomPrototypeSessionTokens,
    tickets: randomPassTickets,
    verifiers: randomPassVerifiers,
    ticketSecrets: randomPublishingTickets,
    proposalNumbers: randomProposalNumbers,
    creators: { includes: (email: Email) => config.creators.has(email) },
    publicLinks: config.publicLinks,
  };
  const reading = {
    listMySpaces: listMySpaces(deps),
    listSpacesSharedWithMe: listSpacesSharedWithMe(deps),
    viewSpace: viewSpace(deps),
  };
  const spending = { spendAllowance: spendAllowance(deps) };
  const publishing = {
    createSpace: createSpace(deps),
    createPrototype: createPrototype(deps),
    prepareVersion: prepareVersion(deps),
    publishVersion: publishVersion(deps),
  };
  const sharing = { grantAccess: grantAccess(deps) };
  return httpApp({
    ...reading,
    ...publishing,
    ...spending,
    ...sharing,
    agents: agentTools(config, {
      ...reading,
      ...spending,
      createSpace: publishing.createSpace,
      createPrototype: publishing.createPrototype,
      publishTexts: publishTexts({ ...deps, ...publishing, wait }),
      viewPrototypeVersions: viewPrototypeVersions(deps),
      issuePublishingTicket: issuePublishingTicket(deps),
      proposeAccess: proposeAccess(deps),
      given: adapters.authorizationServer.given,
      report: adapters.report,
    }),
    report: adapters.report,
    ready: adapters.ready,
    routed: adapters.routed,
    authorizationServer: adapters.authorizationServer,
    resolvePublishingTicket: resolvePublishingTicket(deps),
    resolveSession: resolveSession(deps),
    resolvePrototypeSession: resolvePrototypeSession(deps),
    closeSession: closeSession(deps),
    beginSignIn: beginSignIn(deps),
    completeSignIn: completeSignIn(deps),
    beginPass: beginPass(deps),
    issuePass: issuePass(deps),
    redeemPass: redeemPass(deps),
    origin: config.origin,
    uploads: uploadSource(config.storage),
    assets: adapters.assets,
    privacy: config.privacy,
    prototypesDomain: config.prototypesDomain,
    canCreateSpace: canCreateSpace(deps),
    standingOf: standingOf(deps),
    listSpaces: listSpaces({ ...deps, ...reading }),
    publicLinks: config.publicLinks,
    makePublic: makePublic(deps),
    makePrivate: makePrivate(deps),
    deletePrototype: deletePrototype(deps),
    deleteSpace: deleteSpace(deps),
    viewPrototype: viewPrototype(deps),
    viewOwnedSpace: viewOwnedSpace(deps),
    renameSpace: renameSpace(deps),
    listSpaceAccess: listSpaceAccess(deps),
    viewProposal: viewProposal(deps),
    confirmProposal: confirmProposal({ ...deps, ...sharing }),
    refuseProposal: refuseProposal(deps),
    revokeAccess: revokeAccess(deps),
    listAllowedAgents: listAllowedAgents(deps),
    revokeAgent: revokeAgent(deps),
    explainVisit: explainVisit(deps),
    showPreview: showPreview(deps),
    servePrototypeFile: servePrototypeFile(deps),
  });
}
