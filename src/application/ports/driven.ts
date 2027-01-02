import type { Role, SpaceAccess, SpaceGrants } from "../../domain/access.ts";
import type {
  ProposalId,
  ProposalNumber,
} from "../../domain/access-proposal.ts";
import type {
  Agent,
  ClientId,
  ClientName,
  GrantId,
} from "../../domain/agent.ts";
import type { AgentGrant } from "../../domain/agent-grant.ts";
import type { Email, ProposedEmail } from "../../domain/email.ts";
import type { Holdings } from "../../domain/listed-space.ts";
import type {
  Pass,
  PassChallenge,
  PassId,
  PassTicket,
  PassVerifier,
} from "../../domain/pass.ts";
import type { PreviewPicture } from "../../domain/preview.ts";
import type {
  NewPrototype,
  OpenTo,
  Prototype,
  PrototypeId,
} from "../../domain/prototype.ts";
import type {
  PublishingTicket,
  PublishingTicketId,
} from "../../domain/publishing-ticket.ts";
import type { Result } from "../../domain/result.ts";
import type {
  PrototypeSession,
  PrototypeSessionId,
  PrototypeSessionToken,
  Session,
  SessionId,
  SessionToken,
} from "../../domain/session.ts";
import type {
  NewSpace,
  SeenSpaceName,
  Space,
  SpaceSlug,
} from "../../domain/space.ts";
import type {
  ContentHash,
  LatestVersion,
  PrototypeVersion,
  VersionFile,
  VersionSummary,
} from "../../domain/version.ts";
import type { SecurityEvent } from "./security-event.ts";
import type {
  AccountAsked,
  SignInStart,
  SignInTransaction,
} from "./sign-in.ts";
import type { Site } from "./site.ts";
import type { UploadTarget } from "./upload.ts";

export interface SpaceRepository {
  // Stores the space and the access of a space that owner has just founded,
  // atomically; on a taken slug, stores neither. Tells mayFound how many
  // spaces owner owns and stores nothing when it refuses. Counting and
  // storing are one step that no other insert for the same owner interleaves
  // with.
  insert(
    space: NewSpace,
    owner: Email,
    mayFound: (owned: number) => boolean,
  ): Promise<Result<void, "too-many-spaces" | "slug-taken">>;
  // Each stored space that has one of the slugs, once, in no particular
  // order.
  findBySlugs(slugs: readonly SpaceSlug[]): Promise<readonly Space[]>;
  // Gives the space another name and changes nothing else of it. False,
  // and nothing stored, when no space has this slug.
  rename(slug: SpaceSlug, name: SeenSpaceName): Promise<boolean>;
  // Deletes the space with who views it and every prototype it holds, each
  // as PrototypeRepository.delete does and all left to remove at one
  // instant, as one step: an addition of a prototype, a change of access
  // or a publication either ends before it or finds nothing. now is asked
  // for that instant once the step has waited for whatever was under way.
  // False, with now not asked and nothing stored, when no space has this
  // slug.
  delete(slug: SpaceSlug, now: () => Date): Promise<boolean>;
}

export interface SpaceAccessRepository {
  // undefined when no space has this slug.
  find(space: SpaceSlug): Promise<SpaceAccess | undefined>;
  // Reads the space's access, applies change and stores the grants it
  // returns, as one step that no other update of the same space interleaves
  // with. Stores nothing when the space is missing or change fails. change
  // does no IO, so the step stays short. prototype-not-found, and nothing
  // stored, when the grants share a prototype that the space does not hold:
  // no deletion of a prototype of the space interleaves with the step
  // either. A prototype that is left with no viewer may be read back without
  // its empty entry. The owner stays: a space gets its owner where the
  // owner's spaces are counted, in SpaceRepository.
  update<E extends string>(
    space: SpaceSlug,
    change: (current: SpaceAccess) => Result<SpaceGrants, E>,
  ): Promise<Result<void, E | "space-not-found" | "prototype-not-found">>;
  // The role email holds on each space it is a member of. Prototype shares are
  // not listed.
  rolesOf(email: Email): Promise<ReadonlyMap<SpaceSlug, Role>>;
  // The spaces email does not own and is among the viewers of, or of one of
  // their prototypes.
  sharedWith(email: Email): Promise<ReadonlySet<SpaceSlug>>;
  // What email can view in each space: all of it for a member, otherwise
  // the prototypes shared with them alone. A space where that is nothing
  // has no entry. Names that many pictured prototypes of each at most.
  viewableBy(
    email: Email,
    pictures: number,
  ): Promise<ReadonlyMap<SpaceSlug, Holdings>>;
}

export interface PrototypeRepository {
  // Stores nothing when a prototype already has this id, or had it and was
  // deleted while its files are still to be removed. space-not-found, with
  // mayAdd not asked, when the prototype's space is not stored. Tells
  // mayAdd how many prototypes that space holds and stores nothing when it
  // refuses. Counting and storing are one step that no other insert into
  // the same space and no deletion of it interleaves with.
  insert(
    prototype: NewPrototype,
    mayAdd: (held: number) => boolean,
  ): Promise<
    Result<
      void,
      "space-not-found" | "too-many-prototypes" | "prototype-id-taken"
    >
  >;
  findById(id: PrototypeId): Promise<Prototype | undefined>;
  // In no particular order. Empty when no space has this slug.
  findBySpace(space: SpaceSlug): Promise<readonly Prototype[]>;
  // Deletes the prototype with its versions, what shares it and the
  // prototype sessions at its address, and writes down the instant its
  // files were left to remove, as one step: a publication either ends
  // before it or finds no prototype. now is asked for that instant once the
  // step has waited for whatever was under way, so that the instant is not
  // from before the wait. False, with now not asked and nothing stored,
  // when no prototype has this id.
  delete(id: PrototypeId, now: () => Date): Promise<boolean>;
  // Opens the prototype to anyone since an instant, or to those it is
  // shared with alone, when owner owns its space at that very moment: one
  // step. False, and nothing stored, when they do not, when no prototype has
  // this id, and when it is open so already, whatever the instant.
  open(id: PrototypeId, owner: Email, openTo: OpenTo): Promise<boolean>;
  // Hands remove the id of each prototype deleted at or before an instant,
  // one at a time, the earliest first, and forgets the deletion once remove
  // is done: its id is free again. A deletion that another sweep holds at
  // that moment is left to it. When remove rejects, keeps that deletion
  // and goes on with the others. Resolves to how many it forgot, and to
  // what remove rejected with.
  sweep(
    deletedBy: Date,
    remove: (id: PrototypeId) => Promise<void>,
  ): Promise<{ readonly swept: number; readonly failures: readonly unknown[] }>;
}

export interface PrototypeFileStore {
  // Those of contents that the prototype does not hold, in the order given. A
  // content is held once it was uploaded for this prototype with exactly this
  // size and the store itself computed this hash from it. What another
  // prototype holds does not count.
  missing(
    prototypeId: PrototypeId,
    contents: readonly VersionFile[],
  ): Promise<readonly VersionFile[]>;
  // Where to send a content so that the prototype holds it. The store takes
  // there only bytes of exactly this size and hash, and never replaces a
  // content the prototype holds. The target works for the upload time of
  // the limits, counted from an instant the caller gives, and no longer:
  // whenever it is made, it stops working that long after from. Making a
  // target asks the storage nothing, so many can be made at once.
  uploadTarget(
    prototypeId: PrototypeId,
    content: VersionFile,
    from: Date,
  ): Promise<UploadTarget>;
  // Sends contents itself, so that the prototype holds them. The storage
  // takes the bytes as it does at an upload target counted from that
  // instant, and no later. A content that the prototype holds already stays
  // as it is, which is no failure. Neither is one that another request was
  // sending or removing at that moment: it may be there after or not, which
  // missing tells. Rejects when the storage does not take one, with others
  // sent or not.
  send(
    prototypeId: PrototypeId,
    uploads: readonly {
      readonly content: VersionFile;
      readonly bytes: Uint8Array<ArrayBuffer>;
    }[],
    from: Date,
  ): Promise<void>;
  // Removes everything the storage keeps for the prototype: the contents
  // it holds and whatever else was put at its address. Removing what is
  // not there is no failure, so it can be asked again. Rejects, with the
  // rest left in place, when the storage keeps something that cannot be
  // removed.
  removeAll(prototypeId: PrototypeId): Promise<void>;
  // Removes the contents with these hashes that the prototype holds,
  // whatever their size, and nothing else. Removing what is not there is
  // no failure, so it can be asked again. Rejects, with some of them left
  // in place, when the storage fails. The storage is asked to remove them
  // a lot at a time. maySend is asked before each lot, never ahead for a
  // later one, and the requests of the lot leave as soon as it has said
  // yes: once it says no, the storage is asked for nothing more and this
  // rejects. Whatever it rejects for, what the storage was asked before
  // may still be under way: it takes effect when the storage does what it
  // received, which this does not wait for.
  remove(
    prototypeId: PrototypeId,
    hashes: readonly ContentHash[],
    maySend: () => Promise<boolean>,
  ): Promise<void>;
  // The bytes of a content. The caller has checked that a version of the
  // prototype has a file with this content.
  read(
    prototypeId: PrototypeId,
    content: VersionFile,
  ): Promise<ReadableStream<Uint8Array>>;
}

export interface PrototypeVersionRepository {
  // undefined while the prototype has no version.
  latest(prototypeId: PrototypeId): Promise<PrototypeVersion | undefined>;
  // The latest versions of the prototype, the newest first, most of them
  // at most. None while the prototype has no version, or is not stored.
  recent(
    prototypeId: PrototypeId,
    most: number,
  ): Promise<readonly VersionSummary[]>;
  // The latest version of each of these prototypes that has one.
  latestOfEach(
    prototypeIds: readonly PrototypeId[],
  ): Promise<ReadonlyMap<PrototypeId, LatestVersion>>;
  // Writes down that the storage may come to hold contents with these
  // hashes for the prototype through upload targets counted from an
  // instant, so that sweep leaves them alone until none of those targets
  // can still work, and finds them afterwards. An instant already written
  // down for a content stays when it is later. removal-under-way, and
  // nothing stored, when sweep is removing one of them from the storage:
  // a target for it could bring it back before the removal is over.
  // prototype-not-found, and nothing stored, when no prototype has this
  // id.
  claim(
    prototypeId: PrototypeId,
    hashes: readonly ContentHash[],
    from: Date,
  ): Promise<Result<void, "prototype-not-found" | "removal-under-way">>;
  // What tells apart the removals that sweep has finished for the
  // prototype: it changes with each, to a value that no prototype ever
  // had. It may change with no removal too, which only refuses a
  // publication that could have been stored. What the storage held when
  // it was read is still there for as long as it has not changed and
  // sweep is not removing it. undefined when no prototype has this id.
  removal(prototypeId: PrototypeId): Promise<bigint | undefined>;
  // Asks next which version follows the prototype's latest, and resolves to
  // its answer. next answers either with a version numbered one above the
  // latest, 1 for a first version, or with a version that has the latest's
  // number, which means nothing changes and nothing is stored. Two
  // publications of one prototype never store the same number: when
  // another one got in first, next is asked again with the new latest.
  // next is pure, so asking it again is safe.
  //
  // seen is what removal answered before the caller found the contents
  // of the version in the storage. files-missing, and nothing stored, for
  // a version to store when it is no longer what removal answers, or
  // when sweep is removing one of its contents: the caller cannot tell
  // that the storage still holds them.
  //
  // Once it has stored a version, the prototype keeps its keep latest
  // versions and loses the others in the same step. The contents of
  // those are written down as claim does, from the instant the new
  // version was created at, for sweep to remove those that no version
  // uses any more.
  //
  // prototype-not-found, with next not asked and nothing stored, when no
  // prototype has this id.
  publish(
    prototypeId: PrototypeId,
    next: (latest: PrototypeVersion | undefined) => PrototypeVersion,
    seen: bigint,
    keep: number,
  ): Promise<Result<PrototypeVersion, "prototype-not-found" | "files-missing">>;
  // Looks at the contents written down for an instant at or before
  // claimedBy, a prototype at a time: forgets those that a version of the
  // prototype uses, and writes down that it is removing the others, and
  // since when. It then hands them to a removal, with nothing of the
  // database held meanwhile, and forgets them, as one more removal of the
  // prototype, once that is done. It takes over the same way the contents
  // that a sweep has said it was removing for removalTime milliseconds or
  // more.
  //
  // Since when contents are being removed and how long ago that is are
  // read on one clock, that of the storage of these rows, whichever
  // machine sweeps. claimedBy is not: it is compared with the instants
  // that claim and publish were given.
  //
  // removal is asked for the removal of each prototype, and waited for,
  // before anything is written down for it: what it counts from then
  // began no later than since when they are being removed. The removal is
  // handed held, which asks the storage of these rows, with nothing held
  // after it has answered, whether all those contents are still this
  // sweep's to remove and have been for less than sendTime milliseconds:
  // no ever after another sweep took one over, whatever any other clock
  // says. A yes holds for the requests that leave right after it, as long
  // as that one clock is not set forward by the time left before
  // removalTime while they are on their way.
  //
  // When a removal rejects, keeps those contents as being removed and
  // goes on with the other prototypes. Resolves to how many contents a
  // removal was handed and did not reject, and to what removals rejected
  // with: but for a removal none of whose contents is this sweep's any
  // more, which is no failure of it. They went with their prototype, or
  // another sweep took them over and tells of them.
  sweep(
    times: {
      readonly claimedBy: Date;
      readonly sendTime: number;
      readonly removalTime: number;
    },
    removal: () => Promise<
      (
        prototypeId: PrototypeId,
        hashes: readonly ContentHash[],
        held: () => Promise<boolean>,
      ) => Promise<void>
    >,
  ): Promise<{
    readonly removed: number;
    readonly failures: readonly unknown[];
  }>;
}

// The pictures of what prototypes look like: one for each at most, of one of
// its versions, which goes with that version.
export interface PreviewRepository {
  // The prototypes whose latest version has no picture and was not tried
  // that many times already, the one published last first.
  missing(tries: number): Promise<readonly PrototypeId[]>;
  // Keeps the picture of a version in place of what was known of an older
  // one, or of that one. Stores nothing when that version is not stored any
  // more, or when a newer one was pictured or tried.
  keep(
    prototypeId: PrototypeId,
    number: number,
    picture: PreviewPicture,
  ): Promise<void>;
  // Counts one more try of a version that gave no picture, in place of what
  // was known of an older one. Stores nothing when keep would not, or when
  // that version has its picture.
  noteFailure(prototypeId: PrototypeId, number: number): Promise<void>;
  // The picture of that very version. undefined when none of it is kept.
  find(
    prototypeId: PrototypeId,
    number: number,
  ): Promise<PreviewPicture | undefined>;
}

export interface SessionRepository {
  // Rejects when a session already has this id, and keeps that session.
  insert(id: SessionId, session: Session): Promise<void>;
  find(id: SessionId): Promise<Session | undefined>;
  // Writes down that the session was last seen at an instant, if it was last
  // seen at or before staleSince. Stores nothing when there is no such
  // session.
  noteSeen(id: SessionId, at: Date, staleSince: Date): Promise<void>;
  delete(id: SessionId): Promise<void>;
  // Deletes each session opened at or before one instant, or last seen at or
  // before the other.
  deleteDead(since: {
    readonly openedAt: Date;
    readonly lastSeenAt: Date;
  }): Promise<void>;
}

export interface PrototypeSessionRepository {
  // Takes the place of the prototype session that the same session already
  // had for the same prototype, so that neither holds more than one of the
  // other. session-not-found, and nothing stored, when the session it
  // depends on is not stored; prototype-not-found, and nothing stored, when
  // its prototype is not. Rejects when a prototype session of another
  // session or prototype already has this id, and keeps that one.
  insert(
    id: PrototypeSessionId,
    session: PrototypeSession,
  ): Promise<Result<void, "session-not-found" | "prototype-not-found">>;
  // None once the session it depended on is deleted.
  find(id: PrototypeSessionId): Promise<PrototypeSession | undefined>;
}

export interface PassRepository {
  // session-not-found, and nothing stored, when the session it depends on
  // is not stored. Rejects when a pass already has this id, and keeps that
  // one. Its prototype need not be stored.
  insert(id: PassId, pass: Pass): Promise<Result<void, "session-not-found">>;
  // Hands a pass over and deletes it, as one step: of several that take a
  // pass at once, one gets it. None once the session it depended on is
  // deleted.
  take(id: PassId): Promise<Pass | undefined>;
  // Deletes each pass issued at or before an instant.
  deleteIssuedBy(at: Date): Promise<void>;
}

// What the authorization server stores for the agents that call for
// someone: grants, their codes and tokens, and what it keeps of a browser.
// The server reads and writes it by itself.
export interface AuthorizationRecords {
  // Deletes each of them whose time is over, on the clock of the storage.
  deleteExpired(): Promise<void>;
}

// What people gave the clients they allowed, as the authorization server
// stored it.
export interface AgentGrantRepository {
  // Each grant of person that its client still has something to use of, a
  // code, a refresh token, an access token or a ticket to publish, in no
  // particular order. One that was left without any, by a request that
  // never ended for instance, opens nothing.
  usableOf(person: Email): Promise<readonly AgentGrant[]>;
  // Ends every grant that person gave client, usable or not, with its
  // codes, tokens and tickets, as one step: none of them opens anything
  // from then on, nor does one that a request under way was about to
  // store. Tells whether there was any.
  revoke(person: Email, client: ClientId): Promise<boolean>;
}

// The tickets that agents were given to publish. The clock is that of the
// storage, as it is of the grants.
export interface PublishingTicketRepository {
  // Stores a ticket that publishes the prototype under a grant for that
  // many milliseconds, or until the grant ends when that is sooner, and
  // resolves to when it ends. grant-not-found or prototype-not-found, and
  // nothing stored, when either is not stored: once a grant or a prototype
  // is deleted, no ticket is left of it and none comes. Rejects when a
  // ticket already has this id, and keeps that one.
  insert(
    id: PublishingTicketId,
    ticket: { readonly grant: GrantId; readonly prototypeId: PrototypeId },
    lasts: number,
  ): Promise<Result<Date, "grant-not-found" | "prototype-not-found">>;
  // The agent that a ticket was given to, with what its grant lets it do,
  // and the prototype it is for. undefined once the ticket is over or gone.
  find(id: PublishingTicketId): Promise<
    | {
        readonly agent: Agent;
        readonly prototypeId: PrototypeId;
      }
    | undefined
  >;
  // Deletes each ticket whose time is over.
  deleteExpired(): Promise<void>;
}

// The accesses that agents propose to give, until the person each acts for
// answers. The clock is that of the storage, as it is of the grants.
export interface AccessProposalRepository {
  // Stores a proposal to let email open the prototype, made under a grant,
  // for that many milliseconds, or until the grant ends when that is sooner,
  // and resolves to when it ends. grant-not-found or prototype-not-found, and
  // nothing stored, when either is not stored: once a grant or a prototype is
  // deleted, no proposal is left of it and none comes. too-many-proposals,
  // and nothing stored, when as many as most already wait for an answer under
  // the grant: counting and storing are one step that no other insert under
  // that grant interleaves with. Rejects when a proposal already has this id,
  // and keeps that one.
  insert(
    id: ProposalId,
    proposal: {
      readonly grant: GrantId;
      readonly prototypeId: PrototypeId;
      readonly email: ProposedEmail;
    },
    lasts: number,
    most: number,
  ): Promise<
    Result<
      Date,
      "grant-not-found" | "prototype-not-found" | "too-many-proposals"
    >
  >;
  // What is proposed to person, by whom, and how many milliseconds ago and
  // for how many more. undefined once the proposal is over or gone, and for
  // anyone but who gave the grant it was made under.
  find(
    id: ProposalId,
    person: Email,
  ): Promise<
    | {
        readonly prototypeId: PrototypeId;
        readonly email: Email;
        readonly client: ClientId;
        readonly name: ClientName | undefined;
        readonly ago: number;
        readonly left: number;
      }
    | undefined
  >;
  // Hands a proposal over to person and deletes it, as one step: of several
  // that take it at once, one gets it. undefined, and nothing deleted, where
  // find knows none.
  take(
    id: ProposalId,
    person: Email,
  ): Promise<
    { readonly prototypeId: PrototypeId; readonly email: Email } | undefined
  >;
  // Deletes each proposal whose time is over.
  deleteExpired(): Promise<void>;
}

// What agents spend of their allowance, a person and a client together
// whatever the grant. The clock is that of the storage, as it is of the
// grants.
export interface AgentAllowanceRepository {
  // Adds a cost to what the agent spent in the window it is in, or in one of
  // that many milliseconds that begins now when it is in none. Resolves to
  // what that makes and to how many milliseconds are left of the window. One
  // step that no other spending of the agent interleaves with.
  spend(
    agent: Pick<Agent, "person" | "client">,
    cost: number,
    lasts: number,
  ): Promise<{ readonly spent: number; readonly left: number }>;
  // Deletes what was spent in the windows that are over.
  deleteOver(): Promise<void>;
}

export interface SessionTokens {
  // A token that nobody can guess.
  draw(): SessionToken;
  idOf(token: SessionToken): SessionId;
}

export interface PrototypeSessionTokens {
  // A token that nobody can guess.
  draw(): PrototypeSessionToken;
  idOf(token: PrototypeSessionToken): PrototypeSessionId;
}

export interface PassTickets {
  // A ticket that nobody can guess.
  draw(): PassTicket;
  idOf(ticket: PassTicket): PassId;
}

export interface PublishingTicketSecrets {
  // A ticket that nobody can guess.
  draw(): PublishingTicket;
  idOf(ticket: PublishingTicket): PublishingTicketId;
}

export interface ProposalNumbers {
  // A number that nobody can guess.
  draw(): ProposalNumber;
  idOf(number: ProposalNumber): ProposalId;
}

export interface PassVerifiers {
  // A verifier that nobody can guess.
  draw(): PassVerifier;
  // What tells a verifier from any other and gives none away.
  challengeOf(verifier: PassVerifier): PassChallenge;
}

// Who vouches for an e-mail address: someone proves who they are there, and
// their browser comes back with the proof.
export interface IdentityProvider {
  // Each sign-in has a transaction of its own.
  begin(account: AccountAsked): Promise<SignInStart>;
  // The e-mail address proven by what a browser came back with, the query
  // of the address the provider sent it to, for the transaction that browser
  // kept. sign-in-refused when the two do not go together, when the proof
  // was already used or tells of no success, or when it proves no e-mail
  // address that the provider has verified.
  finish(
    returned: URLSearchParams,
    transaction: SignInTransaction,
  ): Promise<Result<Email, "sign-in-refused">>;
}

// Where security events are kept, for whoever watches over an installation.
export interface SecurityJournal {
  // Never throws, and nothing waits for it.
  record(event: SecurityEvent): void;
}

// What comes of one try to picture a site.
export type Shot =
  | { readonly kind: "taken"; readonly picture: PreviewPicture }
  // The camera answered that it could not, or with something else than such
  // a picture: most often for what the site is. reason holds nothing of the
  // site.
  | { readonly kind: "failed"; readonly reason: string }
  // The camera was there and then did not answer. It may be for what the
  // site is too, and the camera may be gone.
  | { readonly kind: "lost"; readonly failure: unknown };

// Something that shows what a site looks like, and to which the site is
// whatever a stranger wrote.
export interface Camera {
  // Opens the entry page of the site, which the camera reaches nowhere else
  // than through what site answers, for the time of the shot alone. Rejects,
  // whatever the site is, when there is no camera or it takes no request.
  shoot(site: Site): Promise<Shot>;
}

export interface Clock {
  now(): Date;
}

// Milliseconds since an instant of its own. Unlike a clock, which is set
// and set again, it never goes back and never jumps ahead: the difference
// between two readings is no more than the time that went by. It can be
// less: a stopwatch stands still while its machine is suspended.
export interface Stopwatch {
  elapsed(): number;
}

export interface IdGenerator {
  spaceSlug(): SpaceSlug;
  prototypeId(): PrototypeId;
}

export interface CreatorAllowlist {
  includes(email: Email): boolean;
}
