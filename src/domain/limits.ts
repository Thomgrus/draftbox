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
} as const;
