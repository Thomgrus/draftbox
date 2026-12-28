# The image of draftbox. It runs the application unless given another
# command: mise run image:smoke runs each, as an installation does.
#
# Each base image is pinned by its digest, which Dependabot moves.
# lint/image-toolchain.ts holds their versions to those of mise.toml.

# The stages that run a command run on the platform that builds: they make
# JavaScript, the same for every platform, and the image of another one
# then takes no emulation.
FROM --platform=$BUILDPLATFORM ghcr.io/pnpm/pnpm:12.31.0@sha256:e995993dd0438c025b50b4aa23206755956c391793a3ee3ad84afe34e843a881 AS pnpm

FROM --platform=$BUILDPLATFORM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS toolchain
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# No package needs a script of its own to run: the compiler of TypeScript
# comes built for each platform.
FROM toolchain AS dependencies
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
  pnpm install --frozen-lockfile --prod --ignore-scripts \
  --store-dir /var/cache/pnpm

FROM toolchain AS build
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
  pnpm install --frozen-lockfile --ignore-scripts --store-dir /var/cache/pnpm
COPY build.sh rolldown.config.ts ./
COPY tsconfig.json tsconfig.build.json tsconfig.browser.json ./
COPY src src
RUN ./build.sh

# Node, its libraries and certificates of authorities, and no shell or
# package manager.
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
# Node reads the type of the modules there.
COPY package.json ./
COPY db/drizzle db/drizzle
COPY --from=dependencies /app/node_modules node_modules
COPY --from=build /app/dist dist
# By number, which an orchestrator can tell is not root. What it runs
# belongs to root, so it cannot change it.
USER 65532:65532
# Reached from outside the container, at the port the host names.
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
# Node runs as the first process: the application stops on this signal by
# itself, and starts no other process that would need reaping.
STOPSIGNAL SIGTERM
# Another command is what follows node in place of this one.
ENTRYPOINT ["/nodejs/bin/node"]
CMD ["--import", "./dist/composition/telemetry.js", "dist/composition/main.js"]
