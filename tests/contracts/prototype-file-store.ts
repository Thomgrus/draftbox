import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { PrototypeFileStore } from "../../src/application/ports/driven.ts";
import type { UploadTarget } from "../../src/application/ports/upload.ts";
import {
  contentsOf,
  parseManifest,
  type VersionFile,
} from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";
import { hero, pricing } from "./store.ts";

// A file storage that holds nothing, and what a browser does with a target:
// send it bytes. sent tells whether the storage took them.
export type FileStorage = {
  readonly files: PrototypeFileStore;
  readonly send: (target: UploadTarget, bytes: Uint8Array) => Promise<boolean>;
};

const always = async () => true;

function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

// The content that these bytes are, or that a size says they are.
export function contentOf(bytes: Uint8Array, size = bytes.length): VersionFile {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const manifest = parseManifest([{ path: "index.html", hash, size }]);
  const [content] = contentsOf(unwrap(manifest));
  if (content === undefined) throw new Error("no content");
  return content;
}

async function textOf(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

const PAGE = bytesOf("<h1>Hero</h1>");
const STYLE = bytesOf("h1 { color: teal }");
// As long as the page, to the byte.
const OTHER = bytesOf("<h1>Zero</h1>");
const page = contentOf(PAGE);
const style = contentOf(STYLE);

export function prototypeFileStoreContract(
  open: () => Promise<FileStorage>,
): void {
  describe("PrototypeFileStore", () => {
    test("misses every content while nothing was sent, in the order given", async () => {
      const { files } = await open();

      expect(await files.missing(hero.id, [style, page])).toEqual([
        style,
        page,
      ]);
      expect(await files.missing(hero.id, [])).toEqual([]);
    });

    test("holds a content once its bytes were sent to its target, and gives them back", async () => {
      const { files, send } = await open();

      const sent = await send(
        await files.uploadTarget(hero.id, page, new Date()),
        PAGE,
      );

      expect(sent).toBe(true);
      expect(await files.missing(hero.id, [style, page])).toEqual([style]);
      expect(await textOf(await files.read(hero.id, page))).toBe(
        "<h1>Hero</h1>",
      );
    });

    test("tells about more contents than it asks storage about at once", async () => {
      const { files, send } = await open();
      const contents = Array.from({ length: 40 }, (_, index) =>
        contentOf(bytesOf(`file ${index}`)),
      );
      const [first, last] = [contents[0], contents[39]];
      if (first === undefined || last === undefined) throw new Error("none");
      await send(
        await files.uploadTarget(hero.id, first, new Date()),
        bytesOf("file 0"),
      );
      await send(
        await files.uploadTarget(hero.id, last, new Date()),
        bytesOf("file 39"),
      );

      expect(await files.missing(hero.id, contents)).toEqual(
        contents.slice(1, 39),
      );
    });

    test("holds a content that takes no byte", async () => {
      const { files, send } = await open();
      const nothing = new Uint8Array();
      const empty = contentOf(nothing);

      const sent = await send(
        await files.uploadTarget(hero.id, empty, new Date()),
        nothing,
      );

      expect(sent).toBe(true);
      expect(await files.missing(hero.id, [empty])).toEqual([]);
      expect(await textOf(await files.read(hero.id, empty))).toBe("");
    });

    test.each([
      ["other bytes of the same size", OTHER],
      ["its first bytes only", PAGE.subarray(0, 5)],
      ["its bytes and more", bytesOf("<h1>Hero</h1>\n")],
      ["no byte", new Uint8Array()],
    ])("refuses %s at a content's target", async (_, bytes) => {
      const { files, send } = await open();

      const sent = await send(
        await files.uploadTarget(hero.id, page, new Date()),
        bytes,
      );

      expect(sent).toBe(false);
      expect(await files.missing(hero.id, [page])).toEqual([page]);
    });

    test("refuses bytes at the target of a content declared with another size", async () => {
      const { files, send } = await open();
      const longer = contentOf(PAGE, PAGE.length + 1);

      const sent = await send(
        await files.uploadTarget(hero.id, longer, new Date()),
        PAGE,
      );

      expect(sent).toBe(false);
      expect(await files.missing(hero.id, [longer])).toEqual([longer]);
    });

    test("does not count a content as held under another size", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);

      const longer = contentOf(PAGE, PAGE.length + 1);

      expect(await files.missing(hero.id, [longer, page])).toEqual([longer]);
    });

    test("refuses the bytes of a held content at its target under another size", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);
      const longer = contentOf(PAGE, PAGE.length + 1);

      const sent = await send(
        await files.uploadTarget(hero.id, longer, new Date()),
        PAGE,
      );

      expect(sent).toBe(false);
      expect(await files.missing(hero.id, [longer])).toEqual([longer]);
    });

    test("does not count what another prototype holds", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(pricing.id, page, new Date()), PAGE);

      expect(await files.missing(hero.id, [page])).toEqual([page]);
      expect(await files.missing(pricing.id, [page])).toEqual([]);
    });

    test("takes the bytes of a content once: a second sending is refused and the content stays", async () => {
      const { files, send } = await open();
      const target = await files.uploadTarget(hero.id, page, new Date());
      await send(target, PAGE);

      const again = await send(target, PAGE);
      const anew = await send(
        await files.uploadTarget(hero.id, page, new Date()),
        PAGE,
      );

      expect(again).toBe(false);
      expect(anew).toBe(false);
      expect(await textOf(await files.read(hero.id, page))).toBe(
        "<h1>Hero</h1>",
      );
    });

    test("holds the contents it sent to their targets itself, more than it asks storage about at once", async () => {
      const { files } = await open();
      const sent = Array.from({ length: 40 }, (_, index) =>
        bytesOf(`file ${index}`),
      );
      const contents = sent.map((bytes) => contentOf(bytes));
      const uploads = await Promise.all(
        sent.map(async (bytes) => ({
          target: await files.uploadTarget(
            hero.id,
            contentOf(bytes),
            new Date(),
          ),
          bytes,
        })),
      );

      await files.send(uploads);
      await files.send([]);

      expect(await files.missing(hero.id, [...contents, page])).toEqual([page]);
      expect(
        await textOf(await files.read(hero.id, contentOf(bytesOf("file 7")))),
      ).toBe("file 7");
    });

    test("sends a content it holds already to no effect, and does not fail", async () => {
      const { files, send } = await open();
      const target = await files.uploadTarget(hero.id, page, new Date());
      await send(target, PAGE);

      await files.send([{ target, bytes: PAGE }]);

      expect(await textOf(await files.read(hero.id, page))).toBe(
        "<h1>Hero</h1>",
      );
    });

    test("rejects when storage does not take the bytes it sends, and does not hold them", async () => {
      const { files } = await open();
      const target = await files.uploadTarget(hero.id, page, new Date());

      await expect(files.send([{ target, bytes: OTHER }])).rejects.toThrow();

      expect(await files.missing(hero.id, [page])).toEqual([page]);
    });

    test("removes everything a prototype holds, and nothing of another", async () => {
      const { files, send } = await open();
      const contents = Array.from({ length: 40 }, (_, index) =>
        bytesOf(`file ${index}`),
      );
      for (const bytes of contents) {
        const content = contentOf(bytes);
        await send(
          await files.uploadTarget(hero.id, content, new Date()),
          bytes,
        );
      }
      await send(await files.uploadTarget(pricing.id, page, new Date()), PAGE);
      const held = contents.map((bytes) => contentOf(bytes));

      await files.removeAll(hero.id);

      expect(await files.missing(hero.id, held)).toEqual(held);
      expect(await files.missing(pricing.id, [page])).toEqual([]);
    });

    test("removes the one content a prototype holds, which can be sent anew", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);

      await files.removeAll(hero.id);
      const anew = await send(
        await files.uploadTarget(hero.id, page, new Date()),
        PAGE,
      );

      expect(anew).toBe(true);
      expect(await files.missing(hero.id, [page])).toEqual([]);
    });

    test("removes nothing, and does not fail, for a prototype that holds nothing", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(pricing.id, page, new Date()), PAGE);

      await files.removeAll(hero.id);
      await files.removeAll(hero.id);

      expect(await files.missing(pricing.id, [page])).toEqual([]);
    });

    test("removes the contents with the hashes given, more than it asks storage about at once, and nothing else", async () => {
      const { files, send } = await open();
      const contents = Array.from({ length: 40 }, (_, index) =>
        bytesOf(`file ${index}`),
      );
      for (const bytes of [...contents, PAGE, STYLE]) {
        await send(
          await files.uploadTarget(hero.id, contentOf(bytes), new Date()),
          bytes,
        );
      }
      await send(await files.uploadTarget(pricing.id, page, new Date()), PAGE);
      const gone = [...contents.map((bytes) => contentOf(bytes)), page];

      await files.remove(
        hero.id,
        gone.map(({ hash }) => hash),
        always,
      );

      expect(await files.missing(hero.id, [...gone, style])).toEqual(gone);
      expect(await files.missing(pricing.id, [page])).toEqual([]);
    });

    test("removes a content, which can be sent anew", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);

      await files.remove(hero.id, [page.hash], always);
      const anew = await send(
        await files.uploadTarget(hero.id, page, new Date()),
        PAGE,
      );

      expect(anew).toBe(true);
      expect(await files.missing(hero.id, [page])).toEqual([]);
    });

    test("removes no content, and does not fail, when the prototype holds none of the hashes given", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, style, new Date()), STYLE);

      await files.remove(hero.id, [page.hash], always);
      // With nothing to ask of storage, whether it may is not asked.
      await files.remove(hero.id, [], async () => false);

      expect(await files.missing(hero.id, [style])).toEqual([]);
    });

    test("removes nothing and rejects when it may send nothing", async () => {
      const { files, send } = await open();
      await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);

      const removal = files.remove(hero.id, [page.hash], async () => false);

      await expect(removal).rejects.toThrow();
      expect(await files.missing(hero.id, [page])).toEqual([]);
    });

    test("removes what it asked for while it could send, leaves the rest and rejects", async () => {
      const { files, send } = await open();
      // More than it asks storage about at once.
      const contents = Array.from({ length: 17 }, (_, index) =>
        contentOf(bytesOf(`file ${index}`)),
      );
      for (const [index, content] of contents.entries()) {
        await send(
          await files.uploadTarget(hero.id, content, new Date()),
          bytesOf(`file ${index}`),
        );
      }
      let asked = 0;

      const removal = files.remove(
        hero.id,
        contents.map(({ hash }) => hash),
        async () => {
          asked += 1;
          return asked === 1;
        },
      );

      await expect(removal).rejects.toThrow();
      // Before the first lot, and before the next, however many contents
      // a lot is: the first of them all is gone, the last is not.
      expect(asked).toBe(2);
      const missing = await files.missing(hero.id, contents);
      expect(missing).toContainEqual(contents.at(0));
      expect(missing).not.toContainEqual(contents.at(-1));
    });
  });
}
