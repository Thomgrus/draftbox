// The addresses of the pages, and of what they send their forms to. A page
// links to nothing that is not spelled here.
import type { AccountAsked } from "../../../application/ports/sign-in.ts";
import type { ProposalNumber } from "../../../domain/access-proposal.ts";
import type { PrototypeId } from "../../../domain/prototype.ts";
import type { SpaceSlug } from "../../../domain/space.ts";
import { CHOOSE_ACCOUNT, SIGN_IN } from "../sign-in-addresses.ts";

export { SIGN_IN } from "../sign-in-addresses.ts";

export const HOME = "/";
// No slug and no id is spelled "new".
export const NEW_SPACE = "/spaces/new";
export const SPACE = "/spaces/:slug";
export const NEW_PROTOTYPE = "/spaces/:slug/prototypes/new";
export const PROTOTYPE = "/spaces/:slug/prototypes/:id";
// The picture of its latest version: no page.
export const PROTOTYPE_PREVIEW = "/spaces/:slug/prototypes/:id/preview";
export const PROTOTYPE_ACCESS = "/spaces/:slug/prototypes/:id/access";
export const PROTOTYPE_ACCESS_REMOVAL =
  "/spaces/:slug/prototypes/:id/access/removal";
export const PROTOTYPE_DELETION = "/spaces/:slug/prototypes/:id/deletion";
export const PROTOTYPE_PUBLIC = "/spaces/:slug/prototypes/:id/public";
export const PROTOTYPE_PUBLIC_REMOVAL =
  "/spaces/:slug/prototypes/:id/public/removal";
export const SPACE_ACCESS = "/spaces/:slug/access";
export const SPACE_ACCESS_REMOVAL = "/spaces/:slug/access/removal";
export const SPACE_SETTINGS = "/spaces/:slug/settings";
export const SPACE_DELETION = "/spaces/:slug/deletion";
export const AGENTS = "/agents";
export const AGENT_REVOCATION = "/agents/revocation";
// uid is what the authorization server knows a request by.
export const AGENT_REQUEST = "/agents/requests/:uid";
export const AGENT_REQUEST_FAILED = "/agents/requests";
// Where the person an agent acts for answers an access that it proposes.
export const PROPOSAL = "/proposals/:number";
export const PREFERENCES = "/preferences";
export const PRIVACY = "/privacy";
export const SIGN_OUT = "/sign-out";
// Where someone who went to the address of a prototype and cannot open it
// is sent. No page is at the address that names none of them: who asked for
// what can be no prototype finds the page of an address with nothing.
export const VISITS = "/visits";
export const VISIT = "/visits/:id";
// Leads to the site of a prototype, for who signs in to go there.
export const VISIT_SITE = "/visits/:id/site";
// Where someone who did not get through signing in is sent, and someone
// whom an error stopped on the way.
export const UNFINISHED = "/sign-in/unfinished";
export const FAILED = "/failed";
// A file may sit in a folder: its name is the rest of the address.
export const ASSET = "/assets/:version/:name{.+}";

// What the bar of every page leads to.
export type Section = "spaces" | "agents";

// What a path begins with, and the section its page belongs to. The home
// page of someone signed in is the list of their spaces.
const SECTIONS: ReadonlyMap<string | undefined, Section> = new Map([
  ["", "spaces"],
  ["spaces", "spaces"],
  ["agents", "agents"],
  ["proposals", "spaces"],
]);

// The section that the page at path belongs to, if any.
export function sectionOf(path: string): Section | undefined {
  const [, first] = path.split("/");
  return SECTIONS.get(first);
}

// Where a file of the pages is served, for as long as no file changes.
export function assetPath(version: string, name: string): string {
  return `/assets/${version}/${name}`;
}

// Where the API takes the versions of a prototype, as api.ts answers: what
// the script that publishes one asks.
export function versionsApiPath(id: PrototypeId): string {
  return `/api/prototypes/${id}/versions`;
}

// Where the page of a space is.
export function spacePath(slug: SpaceSlug): string {
  return `/spaces/${slug}`;
}

// Where the page that adds a prototype to a space is, and where its form is
// sent.
export function newPrototypePath(slug: SpaceSlug): string {
  return `/spaces/${slug}/prototypes/new`;
}

// Where the page of a prototype of a space is.
export function prototypePath(slug: SpaceSlug, id: PrototypeId): string {
  return `/spaces/${slug}/prototypes/${id}`;
}

// Where the picture of a prototype of a space is, when it has one.
export function previewPath(slug: SpaceSlug, id: PrototypeId): string {
  return `/spaces/${slug}/prototypes/${id}/preview`;
}

// Where the form that shares a prototype of a space with someone is sent.
export function prototypeAccessPath(slug: SpaceSlug, id: PrototypeId): string {
  return `/spaces/${slug}/prototypes/${id}/access`;
}

// Where the form that takes back the share of a prototype is sent.
export function prototypeAccessRemovalPath(
  slug: SpaceSlug,
  id: PrototypeId,
): string {
  return `/spaces/${slug}/prototypes/${id}/access/removal`;
}

// Where the page that asks whether to delete a prototype of a space is,
// and where its form is sent.
export function prototypeDeletionPath(
  slug: SpaceSlug,
  id: PrototypeId,
): string {
  return `/spaces/${slug}/prototypes/${id}/deletion`;
}

// Where the page that asks whether to open a prototype of a space to anyone
// who has its address is, and where its form is sent.
export function prototypePublicPath(slug: SpaceSlug, id: PrototypeId): string {
  return `/spaces/${slug}/prototypes/${id}/public`;
}

// Where the form that takes that back is sent.
export function prototypePublicRemovalPath(
  slug: SpaceSlug,
  id: PrototypeId,
): string {
  return `/spaces/${slug}/prototypes/${id}/public/removal`;
}

// Where the page of who was let into a space is, and where the form that
// lets someone in is sent.
export function spaceAccessPath(slug: SpaceSlug): string {
  return `/spaces/${slug}/access`;
}

// Where the form that takes an access back is sent.
export function spaceAccessRemovalPath(slug: SpaceSlug): string {
  return `/spaces/${slug}/access/removal`;
}

// Where the page of the settings of a space is, and where the form that
// renames the space is sent.
export function spaceSettingsPath(slug: SpaceSlug): string {
  return `/spaces/${slug}/settings`;
}

// Where the page that asks whether to delete a space is, and where its
// form is sent.
export function spaceDeletionPath(slug: SpaceSlug): string {
  return `/spaces/${slug}/deletion`;
}

// Where someone is asked whether a client may act for them, and where the
// form that answers is sent.
export function agentRequestPath(uid: string): string {
  return `/agents/requests/${uid}`;
}

// Where someone is asked about an access that an agent proposes, and where
// the form that answers is sent.
export function proposalPath(number: ProposalNumber): string {
  return `/proposals/${number}`;
}

// Where the page is that someone who cannot open a prototype is sent to.
export function visitPath(id: PrototypeId): string {
  return `/visits/${id}`;
}

// What a query says for someone to sign in with an account and come back to
// page, a path and a query of the application.
export function pageQuery(page: string, account: AccountAsked): string {
  const query = `return=${encodeURIComponent(page)}`;
  return account === "chosen" ? `${query}&${CHOOSE_ACCOUNT}` : query;
}

// Where someone signs in with an account to come back to page.
export function signInPath(page: string, account: AccountAsked): string {
  return `${SIGN_IN}?${pageQuery(page, account)}`;
}

// Where someone chooses the account they sign in with, then goes to the
// site of a prototype. They stay signed in as they are until they have.
export function changeAccountPath(id: PrototypeId): string {
  return signInPath(`${visitPath(id)}/site`, "chosen");
}
