# syntax=docker/dockerfile:1
#
# Builds one Next.js app (login, console, demo-rp) as a standalone server.
#
#   docker build -f infra/docker/next-app.Dockerfile \
#     --build-arg PACKAGE=@vrata/login --build-arg PACKAGE_DIR=apps/login .
#
# Requirements on the app: next.config.ts with `output: 'standalone'` and
# `outputFileTracingRoot` set to the repository root; a `public/` directory (may be empty
# apart from .gitkeep); a /healthz route handler.

ARG NODE_IMAGE=node:26-trixie-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs26-debian13:nonroot

# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.26.0
ARG TURBO_VERSION=2.11.13
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
# Without its install script `pnpm` is a placeholder that only a shell can run, and turbo does not
# use one: put the binary in place, for this package alone.
RUN npm install --global --ignore-scripts "pnpm@${PNPM_VERSION}" "turbo@${TURBO_VERSION}" \
 && node "$(npm root --global)/pnpm/install.js"
WORKDIR /repo

# ---------------------------------------------------------------------------------------------
FROM base AS prune
ARG PACKAGE
COPY . .
RUN turbo prune "${PACKAGE}" --docker

# ---------------------------------------------------------------------------------------------
FROM base AS build
ARG PACKAGE
ARG PACKAGE_DIR
COPY --from=prune /repo/out/json/ ./
COPY --from=prune /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# `turbo prune` keeps only what a package.json names; the TypeScript settings are extended by path.
COPY --from=prune /repo/tsconfig.base.json ./
COPY --from=prune /repo/packages/tsconfig/library.json /repo/packages/tsconfig/next.json ./packages/tsconfig/
RUN turbo run build --filter="${PACKAGE}..."
# Distroless has no shell, so CMD cannot expand variables: write a fixed entry file that
# loads the app's standalone server from its monorepo path.
RUN test -n "${PACKAGE_DIR}" \
 && test -f "${PACKAGE_DIR}/.next/standalone/${PACKAGE_DIR}/server.js" \
 && printf "require('./%s/server.js');\n" "${PACKAGE_DIR}" > /repo/standalone-entry.cjs

# ---------------------------------------------------------------------------------------------
FROM ${RUNTIME_IMAGE} AS runtime
# OCI metadata: the open-source images contain only Apache-2.0 code, never ee/ (ADR-0012).
LABEL org.opencontainers.image.licenses="Apache-2.0"
ARG PACKAGE_DIR
WORKDIR /app
COPY --from=build /repo/${PACKAGE_DIR}/.next/standalone/ ./
COPY --from=build /repo/${PACKAGE_DIR}/.next/static ./${PACKAGE_DIR}/.next/static
COPY --from=build /repo/${PACKAGE_DIR}/public ./${PACKAGE_DIR}/public
COPY --from=build /repo/standalone-entry.cjs ./server.cjs
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0
USER 65532:65532
EXPOSE 3000
CMD ["server.cjs"]
