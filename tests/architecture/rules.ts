import {
  type Checkable,
  type FileInfo,
  projectFiles,
  type Violation,
} from "archunit";

const IMPORT_SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

function importsOnlyRelativePaths(file: FileInfo): boolean {
  return [...file.content.matchAll(IMPORT_SPECIFIER)].every(([, specifier]) =>
    specifier?.startsWith("."),
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function checkAll(checks: readonly Checkable[]): Promise<Violation[]> {
  return (await Promise.all(checks.map((check) => check.check()))).flat();
}

function layerImportsOnly(
  root: string,
  layer: string,
  allowedLayers: readonly string[],
): Promise<Violation[]> {
  const allowed = allowedLayers
    .map((allowedLayer) => escapeRegExp(`${root}/${allowedLayer}/`))
    .join("|");
  const layerFiles = () => projectFiles().inFolder(`${root}/${layer}/**`);
  return checkAll([
    layerFiles()
      .shouldNot()
      .dependOnFiles()
      .inPath(new RegExp(`^(?!${allowed})`)),
    layerFiles()
      .should()
      .adhereTo(importsOnlyRelativePaths, `${layer} must not import packages`),
  ]);
}

export function architectureRules(root: string) {
  return {
    "domain imports only domain": () =>
      layerImportsOnly(root, "domain", ["domain"]),
    "application imports only domain and application": () =>
      layerImportsOnly(root, "application", ["domain", "application"]),
    "only the composition root imports adapters": () =>
      projectFiles()
        .inPath(new RegExp(`^${escapeRegExp(root)}/(?!adapters/|composition/)`))
        .shouldNot()
        .dependOnFiles()
        .inFolder(`${root}/adapters/**`)
        // Adapters may not exist yet; the layer rules above guard against empty layers.
        .check({ allowEmptyTests: true }),
    "no import cycles": () =>
      projectFiles().inFolder(`${root}/**`).should().haveNoCycles().check(),
  } satisfies Record<string, () => Promise<Violation[]>>;
}

export type RuleName = keyof ReturnType<typeof architectureRules>;
