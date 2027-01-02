import type { PrototypeId, PrototypeLabel } from "../../domain/prototype.ts";
import type { Result } from "../../domain/result.ts";
import type { Visitor } from "../../domain/visitor.ts";
import type { ServedContent } from "./site.ts";

// The use cases that someone who did not sign in may run. Every other one
// takes an Email or an Actor, which a public prototype gives nobody.

// What the prototype's latest version answers to a request for path, the
// decoded path of the URL without its leading slash. A missing prototype and
// one that the visitor may not see both read as prototype-not-found, whatever
// versions it has: only who may see it is told that it has no version, or no
// file at path, by file-not-found. Who did not sign in sees a public one
// alone, and the others are then looked at no further than a missing one.
export interface ServePrototypeFile {
  execute(query: {
    readonly visitor: Visitor;
    readonly prototypeId: PrototypeId;
    readonly path: string;
  }): Promise<Result<ServedContent, "prototype-not-found" | "file-not-found">>;
}

// What someone may be told of a prototype whose address showed them nothing:
// whether it has a version and, when they were let in by their own address,
// its label. Who opens it for it is public is not told its label, which its
// owner made public nowhere. A missing prototype and one that the visitor may
// not see both read as prototype-not-found. The journal is told nothing: it
// was when they were refused at that address.
export interface ExplainVisit {
  execute(query: {
    readonly visitor: Visitor;
    readonly prototypeId: PrototypeId;
  }): Promise<
    Result<
      {
        readonly label: PrototypeLabel | undefined;
        readonly published: boolean;
      },
      "prototype-not-found"
    >
  >;
}
