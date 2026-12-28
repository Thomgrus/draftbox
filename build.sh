#!/bin/sh
# What mise run build runs, and the image builds with: see its description
# in mise.toml.
#
# Compiled in a directory of its own, then put in place, so that a task
# that runs dist while another builds finds it missing for an instant, not
# half written for seconds. Two builds that end at the same instant can
# still cross: run one task that builds at a time.
set -eu
next="$(mktemp -d dist.XXXXXX)"
trap 'rm -rf "$next"' EXIT
pnpm exec tsc --project tsconfig.build.json --outDir "$next"
cp -R src/adapters/http/ui/assets "$next/adapters/http/ui/assets"
pnpm exec tsc --project tsconfig.browser.json \
  --outDir "$next/adapters/http/ui/assets"
pnpm exec rolldown --config rolldown.config.ts \
  --file "$next/adapters/http/ui/assets/draftbox-publish.mjs"
rm -rf dist
mv "$next" dist
