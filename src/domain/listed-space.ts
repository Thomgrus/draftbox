import type { PrototypeId } from "./prototype.ts";
import type { Space } from "./space.ts";

// What someone can view in a space.
export type Holdings = {
  // How many prototypes, one at least.
  readonly prototypes: number;
  // How many of them their owner made public, which an installation may not
  // let any be.
  readonly madePublic: number;
  // Undefined while none has a version.
  readonly published:
    | {
        // When the last version of any of them was.
        readonly last: Date;
        // Those whose latest version has a picture, the one published last
        // first, and no more of them than were asked for.
        readonly pictured: readonly PrototypeId[];
      }
    | undefined;
};

// A space as one of a list of someone's.
export type ListedSpace = {
  readonly space: Space;
  // Undefined while there is nothing in it for them to view.
  readonly holds: Holdings | undefined;
};
