// One file of a site: where its address is under the address of the site,
// and its bytes.
export type SiteFile = { readonly path: string; readonly bytes: Blob };

// The site that the files of a folder someone chose make, each told by
// its path from where the folder is, the name of the folder first, as a
// browser tells it. The folder is the root of the site, so its own name is
// in no address. A path is spelled the one way an address is, composed,
// whatever the system the folder comes from. What a system, an editor or a
// tool hides in a folder, under a name that starts with a dot, is not for
// those the site is shown to, and is left out. A file that comes with no
// folder in its path says that the browser gave files and no folder,
// as one does that cannot choose a folder: there is then no site to tell.
export function siteIn(
  folder: readonly SiteFile[],
): readonly SiteFile[] | undefined {
  const named = folder.map(({ path, bytes }) => ({
    names: path.normalize("NFC").split("/"),
    bytes,
  }));
  if (named.some(({ names }) => names.length < 2)) return undefined;
  return named
    .map(({ names, bytes }) => ({ names: names.slice(1), bytes }))
    .filter(({ names }) => names.every((name) => !name.startsWith(".")))
    .map(({ names, bytes }) => ({ path: names.join("/"), bytes }));
}
