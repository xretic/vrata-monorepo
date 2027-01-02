# syntax=docker/dockerfile:1
#
# Builds one Node.js service (NestJS app, or the @vrata/db migrate job) from the monorepo.
#
#   docker build -f infra/docker/node-service.Dockerfile --build-arg PACKAGE=@vrata/idp .
#
# Requirements on the package: `build` script producing dist/, `"files": ["dist"]` in its
# package.json, entry point dist/main.js (or override CMD).
#
# Builder and runtime are both Debian 13 (glibc), so native modules such as argon2 built in
# the builder load in the runtime. Renovate pins both base images by digest.

ARG NODE_IMAGE=node:26-trixie-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs26-debian13:nonroot

# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.26.0
ARG TURBO_VERSION=2.11.13
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    TURBO_TELEMETRY_DISABLED=1
# Node.js 25+ no longer ships Corepack; install pinned tool versions explicitly.
# Without its install script `pnpm` is a placeholder that only a shell can run, and turbo does not
# use one: put the binary in place, for this package alone.
RUN npm install --global --ignore-scripts "pnpm@${PNPM_VERSION}" "turbo@${TURBO_VERSION}" \
 && node "$(npm root --global)/pnpm/install.js"
WORKDIR /repo

# ---------------------------------------------------------------------------------------------
FROM base AS prune
ARG PACKAGE
COPY . .
# Produces out/json (package.json files only, for a cacheable install layer) and out/full.
RUN turbo prune "${PACKAGE}" --docker

# ---------------------------------------------------------------------------------------------
FROM base AS build
ARG PACKAGE
COPY --from=prune /repo/out/json/ ./
COPY --from=prune /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# `turbo prune` keeps only what a package.json names; the TypeScript settings are extended by path.
COPY --from=prune /repo/tsconfig.base.json ./
COPY --from=prune /repo/packages/tsconfig/library.json /repo/packages/tsconfig/nest.json ./packages/tsconfig/
RUN turbo run build --filter="${PACKAGE}..."
# Self-contained production folder: the package, its dist/ and production node_modules only.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter "${PACKAGE}" deploy --prod --legacy /out
# A new volume takes its owner from the folder it is mounted on (ADR-0025).
RUN mkdir -p /skeleton/media

# ---------------------------------------------------------------------------------------------
FROM ${RUNTIME_IMAGE} AS runtime
# OCI metadata: the open-source images contain only Apache-2.0 code, never ee/ (ADR-0012).
LABEL org.opencontainers.image.licenses="Apache-2.0"
WORKDIR /app
# Files stay owned by root and are only readable by the service user: code cannot be modified
# at runtime even if the process is compromised.
COPY --from=build /out/ ./
# The one folder the service user may write to, and only with a volume: the file system is read-only.
COPY --from=build --chown=65532:65532 /skeleton/ /data/
ENV NODE_ENV=production
USER 65532:65532
EXPOSE 3000
# The distroless entrypoint is `node`; CMD is the script to run.
CMD ["dist/main.js"]
