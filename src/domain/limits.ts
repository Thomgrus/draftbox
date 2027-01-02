// How much of each thing draftbox takes. The rule that enforces a limit reads
// it from here.
export const LIMITS = {
  // The longest address a mail server takes (RFC 5321).
  emailLength: 254,
  // The longest address an agent may propose to give access to. A longer one
  // is not read whole at a glance, and the person types it themselves.
  proposedEmailLength: 64,
  // OAuth sets no bound. A client is known by the address of a document
  // that describes it, and an address is rarely taken past this.
  clientIdLength: 2048,
  // What a client calls itself is shown to the person it asks: a name,
  // not a text.
  clientNameLength: 100,
  spaceNameLength: 100,
  prototypeLabelLength: 100,
  prototypeFilePathLength: 512,
  filesPerVersion: 200,
  // Files are served through a hosting function, which cannot send a larger
  // body.
  fileSize: 4 * 1024 * 1024,
  versionSize: 20 * 1024 * 1024,
  // A space is shared with a few people, not published. The bound also keeps
  // short what one change of access has to store again.
  grantsPerSpace: 500,
  spacesPerOwner: 50,
  prototypesPerSpace: 100,
  // A publication past it drops the oldest version.
  versionsPerPrototype: 50,
  // In bytes. The picture of a page is a few thousand, and one of noise
  // alone, which nothing makes smaller, stays well under it.
  previewPictureSize: 256 * 1024,
  // How many times the picture of a version is tried. More than once, for
  // the camera cannot tell a page it will never picture from a machine too
  // busy at that moment; and not for ever, for it would be at every run.
  previewTries: 3,
  // How many pictures one run tries to take, and how long after it began it
  // starts no other, in milliseconds: on a schedule of every five minutes, a
  // run is over before the next one, or nearly. That one then does nothing.
  previewsPerRun: 10,
  previewRunTime: 4 * 60 * 1000,
  // How many pictures stand for a space in a list: its prototypes published
  // last, in what a card has room for.
  picturesPerSpace: 3,
  // In milliseconds. A session ends this long after it was opened, however
  // much it is used, and sooner when it goes unused for the idle time.
  sessionAge: 7 * 24 * 60 * 60 * 1000,
  sessionIdleTime: 24 * 60 * 60 * 1000,
  // In milliseconds. How long a browser has to send a content to its upload
  // target: enough for a large file on a slow line, too little for a target
  // found later to be of use.
  uploadTime: 15 * 60 * 1000,
  // In milliseconds. What the sweep adds to the upload time before it
  // removes the files of a deleted prototype: for clocks that differ from
  // one machine to another, for the end of a deletion, which comes a moment
  // after the instant it wrote down, and for an upload that began just
  // before its target stopped working, which the storage lets finish.
  sweepMargin: 5 * 60 * 1000,
  // In milliseconds. A sweep that removes contents asks the storage to
  // remove them a lot at a time. Before each lot it asks the database
  // whether they are still its own to remove and have been for less than
  // the send time, by the clock of the database, and it sends nothing more
  // once the answer is no. Another sweep takes them over once the removal
  // time is over by that same clock, and a version may then come to use
  // one of them again: after that the first is told no, whatever its own
  // machine did meanwhile, were it suspended. The sweep also counts the
  // send time on a stopwatch of its own, which can only make it stop
  // sooner. By the time contents are taken over, what was asked of the
  // storage has to be done, or never to be. The six minutes between the
  // two times are for what is still assumed:
  // - the sweep is not held up for minutes between the answer of the
  //   database and the requests of that one lot leaving;
  // - a request reaches the storage or is given up within what the
  //   storage is given to start its answer, seconds;
  // - the storage does what it received within minutes, or never;
  // - the clock of the database is not set forward by minutes, by a
  //   correction or by another database taking its place, while the
  //   requests of one lot are on their way: the six minutes are counted
  //   on it.
  // The send time is far more than as many contents as a sweep takes at
  // once need.
  removalSendTime: 4 * 60 * 1000,
  removalTime: 10 * 60 * 1000,
  // In milliseconds. How long someone has to prove who they are once a
  // sign-in has begun.
  signInTime: 10 * 60 * 1000,
  // In milliseconds. How long a browser has to bring a pass from the
  // application to the address of a prototype: two redirections, which no
  // one waits on.
  passTime: 60 * 1000,
  // How many spaces an agent is given in one answer. Anyone may share a
  // space with someone, so the whole list of them has no bound.
  spacesPerAgentAnswer: 50,
  // In bytes. The longest call of an agent. The text of a site is the most
  // that one holds, and a model writes each character of it: a site that
  // takes more is not one to send so.
  agentCallSize: 1024 * 1024,
  // What all that acts for one person through one client may spend, in each
  // window of that many milliseconds from its first call, and what a call
  // costs by the scope it takes. Ten agents at work at once stay within it,
  // each with a call that reads a second or one that publishes every ten.
  agentAllowance: 600,
  agentAllowanceTime: 60 * 1000,
  agentCallCost: { read: 1, publish: 10 },
  // In milliseconds. How long someone has to answer a client that asks to
  // act for them, each time the authorization server sends them to a page:
  // the time to sign in, then as long again to read what is asked.
  authorizationTime: 20 * 60 * 1000,
  // In milliseconds. How long a client has to exchange the code it was
  // sent for tokens: one request, which no one waits on.
  authorizationCodeTime: 60 * 1000,
  // In milliseconds. An access token is what a client shows at each call,
  // and whoever reads one on its way uses it until it ends.
  accessTokenAge: 15 * 60 * 1000,
  // In milliseconds. How long an agent has to publish a folder with the
  // ticket it was given: as long as a content has to be sent.
  publishingTicketAge: 15 * 60 * 1000,
  // In milliseconds. How long someone has to answer an access that an agent
  // proposes: they are in the middle of talking to it.
  accessProposalTime: 15 * 60 * 1000,
  // How many of them wait for an answer at once under one grant. A person who
  // is asked more confirms by habit.
  accessProposalsPerGrant: 3,
  // In milliseconds. What one consent gives ends this long after it was
  // given, however much it is used: its refresh tokens end with it, and
  // the client then asks the person again.
  agentGrantAge: 30 * 24 * 60 * 60 * 1000,
  // In milliseconds. How long a migration of the database waits for
  // another one to end, then for each lock that the application holds.
  // Meanwhile every query of the application that needs that lock waits
  // behind it, so a migration that cannot have it at once fails and is
  // tried again: one written to expand, then contract, a schema needs no
  // lock for long.
  migrationWaitTime: 60 * 1000,
  migrationLockTime: 5 * 1000,
} as const;
