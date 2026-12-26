// How much of each thing draftbox takes. The rule that enforces a limit reads
// it from here.
export const LIMITS = {
  // The longest address a mail server takes (RFC 5321).
  emailLength: 254,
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
  // In milliseconds, both counted from the instant a sweep wrote down
  // that it was removing contents. Until the send time is over, it may ask
  // the storage to remove one of them, and never after. Once the removal
  // time is over, another sweep takes them over and a version may come to
  // use one of them again: by then, what the first asked is done or never
  // will be. The six minutes between the two are for the request that left
  // last to reach the storage, which takes no longer than the storage is
  // given to start its answer, seconds; for the storage to do what it
  // received; and for the clocks of two machines that sweep at once to
  // differ. The send time is far more than as many contents as a sweep
  // takes at once need.
  removalSendTime: 4 * 60 * 1000,
  removalTime: 10 * 60 * 1000,
  // In milliseconds. How long someone has to prove who they are once a
  // sign-in has begun.
  signInTime: 10 * 60 * 1000,
  // In milliseconds. How long a browser has to bring a pass from the
  // application to the address of a prototype: two redirections, which no
  // one waits on.
  passTime: 60 * 1000,
} as const;
