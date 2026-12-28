// One file of a site: where its address is under the address of the site,
// and its bytes.
export type SiteFile = { readonly path: string; readonly bytes: Blob };

// Whether a system, an editor or a tool hides what has this name: it is
// not for those a site is shown to.
export const isHidden = (name: string) => name.startsWith(".");

// The site that the files of a folder make, each told by its path in the
// folder. A path is spelled the one way an address is, composed, whatever
// the system the folder comes from. What is hidden, or in what is hidden,
// is left out.
export function siteOf(files: readonly SiteFile[]): readonly SiteFile[] {
  return files
    .filter(({ path }) => !path.split("/").some(isHidden))
    .map(({ path, bytes }) => ({ path: path.normalize("NFC"), bytes }));
}

// The site that the files of a folder someone chose make, each told by
// its path from where the folder is, the name of the folder first, as a
// browser tells it. The folder is the root of the site, so its own name is
// in no address. A file that comes with no folder in its path says that the
// browser gave files and no folder, as one does that cannot choose a folder:
// there is then no site to tell.
export function siteIn(
  folder: readonly SiteFile[],
): readonly SiteFile[] | undefined {
  if (folder.some(({ path }) => !path.includes("/"))) return undefined;
  return siteOf(
    folder.map(({ path, bytes }) => ({
      path: path.slice(path.indexOf("/") + 1),
      bytes,
    })),
  );
}
