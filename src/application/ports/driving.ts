import type { AccessTarget } from "../../domain/access.ts";
import type { ProposalNumber } from "../../domain/access-proposal.ts";
import type {
  Actor,
  Agent,
  AgentScope,
  Allowed,
  ClientId,
  ClientName,
} from "../../domain/agent.ts";
import type { AgentGrant } from "../../domain/agent-grant.ts";
import type { Email, ProposedEmail } from "../../domain/email.ts";
import type { ListedSpace } from "../../domain/listed-space.ts";
import type {
  PassChallenge,
  PassTicket,
  PassVerifier,
} from "../../domain/pass.ts";
import type { PreviewPicture } from "../../domain/preview.ts";
import type { Prototype, PrototypeId } from "../../domain/prototype.ts";
import type { PublishingTicket } from "../../domain/publishing-ticket.ts";
import type { Result } from "../../domain/result.ts";
import type {
  PrototypeSessionToken,
  SessionToken,
} from "../../domain/session.ts";
import type { Space, SpaceSlug, Standing } from "../../domain/space.ts";
import type {
  LatestVersion,
  ManifestError,
  PrototypeVersion,
  VersionSummary,
} from "../../domain/version.ts";
import type {
  AccountAsked,
  SignInStart,
  SignInTransaction,
} from "./sign-in.ts";
import type { Upload } from "./upload.ts";

// The actor of a use case is who runs it. An Email is a person who signed
// in, and nobody else runs a use case that takes only that. An Actor is
// that person, or an agent that acts for them and holds the scope named:
// what the use case says of the actor is then said of the person the agent
// acts for, whose rights it has as they are when the use case runs.

// too-many-spaces when the actor already owns as many spaces as one may.
export interface CreateSpace {
  execute(command: {
    readonly actor: Actor<"publish">;
    readonly name: string;
  }): Promise<
    Result<
      Space,
      | "creator-not-allowed"
      | "invalid-space-name"
      | "too-many-spaces"
      | "slug-taken"
    >
  >;
}

// The actor, the owner of space, gives it another name. A missing space and
// an actor who does not own the space both read as space-not-found, whatever
// the name, so a non-owner cannot probe what exists.
export interface RenameSpace {
  execute(command: {
    readonly actor: Email;
    readonly space: SpaceSlug;
    readonly name: string;
  }): Promise<Result<void, "space-not-found" | "invalid-space-name">>;
}

// The actor, the owner of space, deletes it for good, with who views it and
// every prototype it holds, each as DeletePrototype does. A missing space
// and an actor who does not own the space both read as space-not-found.
export interface DeleteSpace {
  execute(command: {
    readonly actor: Email;
    readonly space: SpaceSlug;
  }): Promise<Result<void, "space-not-found">>;
}

// Whether the actor may create spaces at all, however many they own.
export interface CanCreateSpace {
  execute(query: { readonly actor: Email }): boolean;
}

// What the actor may do about spaces of their own, now.
export interface StandingOf {
  execute(query: { readonly actor: Email }): Promise<Standing>;
}

// The spaces the actor owns, newest first, then by slug.
export interface ListMySpaces {
  execute(query: { readonly actor: Actor<"read"> }): Promise<readonly Space[]>;
}

// The spaces the actor does not own and was let into, whole or for one of
// their prototypes: newest first, then by slug.
export interface ListSpacesSharedWithMe {
  execute(query: { readonly actor: Actor<"read"> }): Promise<readonly Space[]>;
}

// The spaces of ListMySpaces and of ListSpacesSharedWithMe, with what the
// actor can view in each, never more: who was let into one prototype is told
// nothing of the others. Where something they can view was published last
// comes first, then those where nothing was, in the order of the two lists.
export interface ListSpaces {
  execute(query: { readonly actor: Email }): Promise<{
    readonly owned: readonly ListedSpace[];
    readonly shared: readonly ListedSpace[];
  }>;
}

// The actor, the owner of space, adds a prototype to it. The prototype has
// nothing to show yet. A missing space and an actor who does not own the space
// both read as space-not-found, so a non-owner cannot probe what exists.
// too-many-prototypes when the space already holds as many as it may.
export interface CreatePrototype {
  execute(command: {
    readonly actor: Actor<"publish">;
    readonly space: SpaceSlug;
    readonly label: string;
  }): Promise<
    Result<
      Prototype,
      | "space-not-found"
      | "invalid-prototype-label"
      | "too-many-prototypes"
      | "prototype-id-taken"
    >
  >;
}

// What is shown of a prototype with its versions.
type PrototypeVersionsView = {
  readonly space: Space;
  readonly prototype: Prototype;
  // Its latest versions, the newest first, as many as the limits list.
  readonly versions: readonly VersionSummary[];
};

// What the owner of a space is shown of one of its prototypes.
type PrototypeView = PrototypeVersionsView & {
  // Who the prototype is shared with on its own, in the order of their
  // characters, whether or not they view the whole space too.
  readonly viewers: readonly Email[];
  // Who views the whole space, and so this prototype, in the same order.
  readonly spaceViewers: readonly Email[];
};

// For the owner of the prototype's space. A missing prototype and an actor
// who does not own its space both read as prototype-not-found.
export interface ViewPrototype {
  execute(query: {
    readonly actor: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<Result<PrototypeView, "prototype-not-found">>;
}

// As ViewPrototype, without who the prototype is shared with: an agent is
// told the address of nobody.
export interface ViewPrototypeVersions {
  execute(query: {
    readonly actor: Actor<"read">;
    readonly prototypeId: PrototypeId;
  }): Promise<Result<PrototypeVersionsView, "prototype-not-found">>;
}

// The actor, the owner of the prototype's space, deletes the prototype for
// good: its versions, what shares it and its address. Nobody reads its
// files from then on; the storage loses them later. A missing prototype and
// an actor who does not own its space both read as prototype-not-found.
export interface DeletePrototype {
  execute(command: {
    readonly actor: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<Result<void, "prototype-not-found">>;
}

// The actor, the owner of the prototype's space, makes the prototype public:
// anyone who has its address opens it, without signing in, until MakePrivate.
// It gives nothing else, in the pages, the API or to an agent. An agent makes
// nothing public, whatever it was allowed: no Actor here. Made public again,
// a prototype stays so since it was. A missing prototype and an actor who
// does not own its space both read as prototype-not-found. public-links-off
// where the installation lets no prototype be public.
export interface MakePublic {
  execute(command: {
    readonly actor: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<Result<void, "prototype-not-found" | "public-links-off">>;
}

// Takes back what MakePublic did, from the next request on: the prototype
// opens to those it is shared with alone. It works wherever an installation
// stands on public links, and on a private one it changes nothing.
export interface MakePrivate {
  execute(command: {
    readonly actor: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<Result<void, "prototype-not-found">>;
}

// Removes what nothing uses any more: the files of the prototypes deleted
// long enough ago that no upload can still add to them, the contents that
// no version of a prototype uses and that no upload can still add, the
// sessions that are over, the passes and the tickets to publish that
// expired and what the authorization server stored for a time that is
// over. It can run at any time, any number of times, and more than once at
// a time. What the storage did not remove of a prototype stays for the
// next run, and the others are still gone through.
export interface Sweep {
  execute(): Promise<{
    // How many deleted prototypes lost their files.
    readonly prototypes: number;
    // How many contents that no version used the storage was asked to
    // remove from prototypes that are still there. One that was to be
    // uploaded and never was counts too.
    readonly contents: number;
    // What the storage failed with, for each prototype it failed for.
    readonly failures: readonly unknown[];
  }>;
}

// A version whose picture failed for what the version is, as far as the
// camera can tell.
export type FailedPreview = {
  readonly prototypeId: PrototypeId;
  readonly number: number;
  readonly reason: string;
};

// Takes the pictures that are missing, of the prototypes whose latest
// version has none, the newest version first: as many as the limits let one
// run take, and the next run goes on. It can run at any time: nothing waits
// for it, and what it does not do is found again by the next run. Not twice
// at a time with one camera, though: a page that is pictured can reach all
// that is shown to the camera at that moment.
export interface TakePreviews {
  execute(): Promise<{
    // How many pictures were taken and kept.
    readonly taken: number;
    // Each has one try less.
    readonly failed: readonly FailedPreview[];
    // How many prototypes still wait for a picture.
    readonly left: number;
    // What kept it from taking a picture that is no fault of a version: the
    // storage, which did not give a file that it may have, or the camera,
    // after which it tries no other.
    readonly failures: readonly unknown[];
  }>;
}

// A prototype with the version its site shows. Undefined while it has none:
// its site then has nothing to show.
type ListedPrototype = Prototype & {
  readonly latest: LatestVersion | undefined;
};

// What the actor sees of a space.
type SpaceView = {
  readonly space: Space;
  // Whether the actor owns the space, and so manages it.
  readonly owned: boolean;
  // Those the actor can view: all of them for a member of the space,
  // otherwise only those shared with the actor. What was published last
  // comes first, then what never was, newest first and by id when created at
  // the same instant.
  readonly prototypes: readonly ListedPrototype[];
};

// A missing space and a space where the actor can view nothing both read as
// space-not-found, unless the actor is a member of a space with no prototype.
export interface ViewSpace {
  execute(query: {
    readonly actor: Actor<"read">;
    readonly space: SpaceSlug;
  }): Promise<Result<SpaceView, "space-not-found">>;
}

// The space with all its prototypes, newest first, for its owner alone:
// a missing space and an actor who does not own it both read as
// space-not-found.
export interface ViewOwnedSpace {
  execute(query: {
    readonly actor: Email;
    readonly space: SpaceSlug;
  }): Promise<
    Result<
      { readonly space: Space; readonly prototypes: readonly Prototype[] },
      "space-not-found"
    >
  >;
}

// The actor, the owner of the prototype's space, describes the files of a new
// version of the prototype. A missing prototype and an actor who does not own
// its space both read as prototype-not-found.
export type VersionCommand = {
  readonly actor: Actor<"publish">;
  readonly prototypeId: PrototypeId;
  readonly files: readonly {
    readonly path: string;
    // The SHA-256 of the file's content, in lowercase hexadecimal.
    readonly hash: string;
    // In bytes.
    readonly size: number;
  }[];
};

// Tells which contents of the version still have to be uploaded, each once,
// in the order of the files, and where to send each. It publishes nothing.
// A content it names, uploaded or already there, stays in the storage for
// the time its targets work, whatever happens to the versions that use it:
// a publication of these files within that time finds them all.
// removal-under-way while the sweep is removing one of the contents, which
// no version used any more: asked again a moment later, it asks for that
// content.
export interface PrepareVersion {
  execute(
    command: VersionCommand,
  ): Promise<
    Result<
      readonly Upload[],
      "prototype-not-found" | "removal-under-way" | ManifestError
    >
  >;
}

// Makes the files the prototype's new version, once every content is
// uploaded. Until then it refuses with files-missing and publishes nothing.
// A prototype keeps as many versions as the limits say: past that, a
// publication drops the oldest. files-missing also when the sweep removed
// contents of the prototype while the publication looked for its own:
// preparing the version again tells what to upload.
// Publishing the files the latest version already has makes no new version
// and answers with that one, so a publication whose answer was lost can be
// sent again. If another publication got in between, sending it again makes
// those files the latest version once more.
export interface PublishVersion {
  execute(
    command: VersionCommand,
  ): Promise<
    Result<
      PrototypeVersion,
      "prototype-not-found" | ManifestError | "files-missing"
    >
  >;
}

// The actor, the owner of the prototype's space, publishes files whose text it
// gives, all of those of the new version: the contents are claimed as
// PrepareVersion does, those that are missing sent to the storage, then
// PublishVersion, each with what it says of the version and of the actor.
// Nothing is published until the storage holds every content. While the sweep
// or another request on the same contents is in the way, it is gone through
// again a few times, for seconds: removal-under-way or files-missing when one
// still is. Rejects when the storage does not take a content. Whatever it ends
// with, it can be asked again with the same files. public tells whether
// anyone who has the address now sees the version.
export interface PublishTexts {
  execute(command: {
    readonly actor: Actor<"publish">;
    readonly prototypeId: PrototypeId;
    readonly files: readonly {
      readonly path: string;
      // Stored in UTF-8.
      readonly text: string;
    }[];
  }): Promise<
    Result<
      { readonly version: PrototypeVersion; readonly public: boolean },
      | "prototype-not-found"
      | "removal-under-way"
      | ManifestError
      | "files-missing"
    >
  >;
}

// Gives the actor, an agent that acts for the owner of the prototype's
// space, a ticket that a program publishes versions of that one prototype
// with, as this agent, any number of times until it ends: once its time is
// over, or as soon as the grant of the agent or the prototype is gone. A
// missing prototype and a person who does not own its space both read as
// prototype-not-found. grant-not-found when the grant ended since the
// agent was known by it. public tells whether anyone who has the address
// sees what is published there, as of now.
export interface IssuePublishingTicket {
  execute(command: {
    readonly actor: Allowed<"publish">;
    readonly prototypeId: PrototypeId;
  }): Promise<
    Result<
      {
        readonly ticket: PublishingTicket;
        readonly prototypeId: PrototypeId;
        readonly endsAt: Date;
        readonly public: boolean;
      },
      "prototype-not-found" | "grant-not-found"
    >
  >;
}

// Takes what a call of an agent costs, by the scope it takes, off the
// allowance of the agent. Resolves to undefined when the call may go on, and
// otherwise to how many seconds to wait before another may.
export interface SpendAllowance {
  execute(command: {
    readonly agent: Agent;
    readonly scope: AgentScope;
  }): Promise<number | undefined>;
}

// The agent that a ticket publishes for and the one prototype it does so
// for, or undefined when the ticket is unknown or has ended. It tells
// nothing of what the person may do, which PrepareVersion and
// PublishVersion find out when they run.
export interface ResolvePublishingTicket {
  execute(query: { readonly ticket: PublishingTicket }): Promise<
    | {
        readonly actor: Allowed<"publish">;
        readonly prototypeId: PrototypeId;
      }
    | undefined
  >;
}

// Has an agent propose that the person it acts for, the owner of the
// prototype's space, lets email open that one prototype. Nobody is let in
// before that person confirms it on the page that the number names. What
// comes back is the same whether email has access already or not, and nothing
// tells the agent what the person answered. A missing prototype and a person
// who does not own its space both read as prototype-not-found.
// grant-not-found when the grant ended since the agent was known by it, and
// too-many-proposals when as many as the limits say wait for an answer.
export interface ProposeAccess {
  execute(command: {
    readonly actor: Allowed<"publish">;
    readonly prototypeId: PrototypeId;
    readonly email: ProposedEmail;
  }): Promise<
    Result<
      { readonly number: ProposalNumber; readonly endsAt: Date },
      "prototype-not-found" | "grant-not-found" | "too-many-proposals"
    >
  >;
}

// What the person an access is proposed to reads before they answer.
export type ProposalView = {
  readonly prototype: Prototype;
  readonly email: Email;
  // What proposed it, and what that called itself when it was allowed.
  readonly client: ClientId;
  readonly name: ClientName | undefined;
  // How many milliseconds ago it did, and for how many more it waits.
  readonly ago: number;
  readonly left: number;
  // Whether there is anything to answer, and then whether the address is
  // the first at its domain that the space hears of.
  readonly asked:
    | { readonly kind: "own-address" | "has-access" }
    | { readonly kind: "to-answer"; readonly firstAtDomain: boolean };
};

// The actor is who the proposal was made to, in a session of theirs. One
// that is unknown, that is over, that was answered and that was made to
// someone else all read as proposal-over, here and where it is answered.
// Reading it changes nothing.
export interface ViewProposal {
  execute(query: {
    readonly actor: Email;
    readonly number: ProposalNumber;
  }): Promise<Result<ProposalView, "proposal-over">>;
}

// Of several answers to one proposal, one counts, and the others read as
// proposal-over. What is given is what the actor may give when they confirm.
// given is false when the space already holds as many grants as it may.
export interface ConfirmProposal {
  execute(command: {
    readonly actor: Email;
    readonly number: ProposalNumber;
  }): Promise<
    Result<
      {
        readonly space: SpaceSlug;
        readonly prototypeId: PrototypeId;
        readonly email: Email;
        readonly given: boolean;
      },
      "proposal-over"
    >
  >;
}

export interface RefuseProposal {
  execute(command: {
    readonly actor: Email;
    readonly number: ProposalNumber;
  }): Promise<
    Result<
      { readonly space: SpaceSlug; readonly prototypeId: PrototypeId },
      "proposal-over"
    >
  >;
}

// The picture of the prototype's latest version, which answers only what
// is asked: picture reads it, and resolves to undefined when a newer one
// took its place meanwhile. A missing prototype, one that another space
// holds, a viewer who may not see it, and a latest version with no picture
// all read as undefined.
export interface ShowPreview {
  execute(query: {
    readonly viewer: Email;
    readonly space: SpaceSlug;
    readonly prototypeId: PrototypeId;
  }): Promise<
    | {
        readonly number: number;
        readonly picture: () => Promise<PreviewPicture | undefined>;
      }
    | undefined
  >;
}

export interface CanViewPrototype {
  execute(query: {
    readonly viewer: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<boolean>;
}

// The actor, the owner of space, lets email view target, or takes that back.
// A missing space, a prototype outside the space and an actor who does not own
// the space all read as space-not-found, so a non-owner cannot probe what
// exists.
type AccessCommand = {
  readonly actor: Email;
  readonly space: SpaceSlug;
  readonly email: Email;
  readonly target: AccessTarget;
};

// too-many-grants when the space already holds as many grants as it may, and
// this one would be new.
export interface GrantAccess {
  execute(
    command: AccessCommand,
  ): Promise<Result<void, "space-not-found" | "too-many-grants">>;
}

export interface RevokeAccess {
  // changed: whether there was anything to take back.
  execute(
    command: AccessCommand,
  ): Promise<Result<{ readonly changed: boolean }, "space-not-found">>;
}

// Who the owner of a space let into it.
type SpaceAccessView = {
  readonly space: Space;
  // Those who view the whole space, in the order of their characters.
  readonly viewers: readonly Email[];
  // The prototypes of the space that are public, newest first and by id when
  // created at the same instant.
  readonly openToAnyone: readonly Prototype[];
  // Each prototype of the space that was shared on its own, newest first
  // and by id when created at the same instant, with those it was shared
  // with, in the order of their characters.
  readonly shares: readonly {
    readonly prototype: Prototype;
    readonly viewers: readonly Email[];
  }[];
};

// For the owner of space. A missing space and an actor who does not own the
// space both read as space-not-found, so a non-owner cannot probe what
// exists.
export interface ListSpaceAccess {
  execute(query: {
    readonly actor: Email;
    readonly space: SpaceSlug;
  }): Promise<Result<SpaceAccessView, "space-not-found">>;
}

// The clients that the actor allowed to act for them and that still can,
// one for each, the last allowed first.
export interface ListAllowedAgents {
  execute(query: { readonly actor: Email }): Promise<readonly AgentGrant[]>;
}

// Ends at once all that the actor gave a client, however many times they
// allowed it. It tells nothing of what there was: a client that they never
// allowed, or that someone else did, is no failure and changes nothing.
export interface RevokeAgent {
  execute(command: {
    readonly actor: Email;
    readonly client: ClientId;
  }): Promise<void>;
}

// Begins a sign-in: where the browser goes for someone to prove who they
// are, and the transaction it keeps until it comes back.
export interface BeginSignIn {
  execute(command: { readonly account: AccountAsked }): Promise<SignInStart>;
}

// Finishes a sign-in with what the browser came back with and the
// transaction it kept, and hands over the token of a new session for the
// e-mail address proven. The session the browser presented until then, if
// any, is closed first: none outlives the sign-in that follows it, even
// when the new session then fails to open. A sign-in that is refused opens
// nothing and closes nothing.
export interface CompleteSignIn {
  execute(command: {
    readonly returned: URLSearchParams;
    // undefined when the browser shows none: it began no sign-in here, or
    // was led to the end of someone else's.
    readonly transaction: SignInTransaction | undefined;
    readonly presented: SessionToken | undefined;
  }): Promise<Result<SessionToken, "sign-in-refused">>;
}

// Who a token stands for, or undefined when no session has it, or when its
// session is over: too old, or left unused for too long.
export interface ResolveSession {
  execute(query: { readonly token: SessionToken }): Promise<Email | undefined>;
}

// Who a token stands for at the address of a prototype, or undefined when
// no prototype session has it, when its prototype session is for another
// prototype, or when the session that one depends on is over.
export interface ResolvePrototypeSession {
  execute(query: {
    readonly token: PrototypeSessionToken;
    readonly prototypeId: PrototypeId;
  }): Promise<Email | undefined>;
}

// Ends the session of a token, which then stands for no one, and the
// prototype sessions that depend on it.
export interface CloseSession {
  execute(command: { readonly token: SessionToken }): Promise<void>;
}

// Begins the way of a browser from the address of a prototype to a
// prototype session there: the verifier it keeps, and the challenge it
// shows the application.
export interface BeginPass {
  execute(): {
    readonly verifier: PassVerifier;
    readonly challenge: PassChallenge;
  };
}

// The ticket of a new pass for whoever a token stands for, or undefined when
// its session is over. Whether they may view the prototype, and whether
// there is such a prototype, changes nothing: the application's answer
// tells neither.
export interface IssuePass {
  execute(command: {
    readonly token: SessionToken;
    readonly prototypeId: PrototypeId;
    readonly challenge: PassChallenge;
  }): Promise<PassTicket | undefined>;
}

// Trades a pass for the token of a prototype session, at the address of a
// prototype. left tells what the browser kept when it left with a
// challenge, its verifier for one, and is handed back with the token. A
// ticket opens nothing twice, whatever came of its first use. pass-refused
// when no pass has the ticket, when the pass is for another prototype, when
// the browser kept nothing for its challenge or another verifier, when it
// was issued too long ago, or when its session is over. prototype-not-found
// when whoever holds that session may not view the prototype, or when there
// is no such prototype.
export interface RedeemPass {
  execute<Left extends { readonly verifier: PassVerifier }>(command: {
    readonly ticket: PassTicket;
    readonly prototypeId: PrototypeId;
    readonly left: (challenge: PassChallenge) => Left | undefined;
  }): Promise<
    Result<
      { readonly token: PrototypeSessionToken; readonly left: Left },
      "pass-refused" | "prototype-not-found"
    >
  >;
}
