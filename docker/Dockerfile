#
# Plain Dockerfile syntax: it builds with Docker BuildKit and with podman/buildah.
#
# Base images are pinned by digest (the multi-arch image index, so amd64 and arm64 both resolve). To refresh:
#   podman pull docker.io/library/node:24-bookworm-slim && podman image inspect --format '{{.Digest}}' <that image>
#   podman manifest inspect <image>@<digest>   # must show mediaType ...image.index... with amd64 and arm64 entries
# and do the same for the distroless tag. Review the new digests before committing them.

ARG NODE_IMAGE=docker.io/library/node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
# Debian 13, not 12: upstream stopped publishing nodejs24-debian12 in February 2026 (its tags are marked deprecated) and
# its OpenSSL has fixable HIGH and CRITICAL findings. Index digest resolved on 2026-12-07 (image published 2026-12-05);
# it lists amd64, arm64, s390x and ppc64le (no 32-bit arm).
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs24-debian13:nonroot@sha256:205ca5a5517c7c6177471aa27774daa918e87e291796688877eded3b01e3f8b6

# ---------------------------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build

# The runtime image must be pinned by digest. It is checked here, in the first stage, so an unpinned reference fails the
# build before anything is produced; the escape exists only for local experiments and prints a warning.
ARG RUNTIME_IMAGE
ARG ALLOW_UNPINNED_RUNTIME=0
RUN case "${RUNTIME_IMAGE}" in \
      *@sha256:*) ;; \
      *) if [ "${ALLOW_UNPINNED_RUNTIME}" = "1" ]; then \
           echo "WARNING: RUNTIME_IMAGE '${RUNTIME_IMAGE}' is not pinned by digest (ALLOW_UNPINNED_RUNTIME=1)" >&2; \
         else \
           echo "RUNTIME_IMAGE '${RUNTIME_IMAGE}' is not pinned by digest; pin it, or pass --build-arg ALLOW_UNPINNED_RUNTIME=1 for a local experiment" >&2; \
           exit 1; \
         fi ;; \
    esac

# Exact version, checked against the `packageManager` field below so the two cannot drift apart. npm verifies the
# registry's integrity metadata; nothing is piped into a shell.
ARG PNPM_VERSION=11.25.0
RUN npm install --global --ignore-scripts "pnpm@${PNPM_VERSION}"

WORKDIR /src
ENV CI=true \
    ASTRO_TELEMETRY_DISABLED=1

# 1. Dependencies: only the lockfile and workspace settings, so this layer is reused until a dependency changes.
#    The release-age gate and the build-script denials are pnpm defaults and stay in force; no flag relaxes them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN test "$(pnpm --version)" = "$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")" \
    || { echo "PNPM_VERSION does not match the packageManager field in package.json" >&2; exit 1; }
RUN pnpm fetch

# 2. Workspace manifests, then an offline install against the fetched store.
COPY packages/core/package.json packages/core/
COPY packages/tools/package.json packages/tools/
COPY packages/cli/package.json packages/cli/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/
RUN pnpm install --frozen-lockfile --offline --filter @tooly/server... --filter @tooly/web...

# 3. Sources and build. The web build keeps the placeholder base path; the server rewrites it at startup.
COPY tsconfig.base.json ./
# The third-party notice generator, shared by the server and the web build.
COPY scripts/lib/licenses scripts/lib/licenses
COPY packages/core packages/core
COPY packages/tools packages/tools
COPY apps/server apps/server
COPY apps/web apps/web
RUN pnpm --filter @tooly/web build && pnpm --filter @tooly/server build

# 4. Assemble exactly what the runtime needs under /rootfs, root-owned and not writable by anyone else.
#    piscina stays outside the bundle (see apps/server/tsdown.config.ts); it has no dependencies of its own, which is
#    asserted so a future release that adds some fails the build here rather than the container at runtime.
#    THIRD_PARTY_LICENSES.txt is written by the bundler from the modules it inlined (plus piscina and Scalar), and the
#    build fails on a missing, unknown or disallowed licence; `set -eu` makes any failing step here fail the build.
COPY LICENSE ./
RUN set -eu; \
    node -e "const p=require('./apps/server/node_modules/piscina/package.json'); if (p.dependencies && Object.keys(p.dependencies).length) { console.error('piscina now has dependencies: ' + Object.keys(p.dependencies)); process.exit(1); }"; \
    mkdir -p /rootfs/app/node_modules /rootfs/app/vendor; \
    cp -r apps/server/dist /rootfs/app/dist; \
    cp apps/server/package.json /rootfs/app/package.json; \
    cp -r apps/server/vendor/scalar /rootfs/app/vendor/scalar; \
    mkdir /rootfs/app/node_modules/piscina; \
    cp -r apps/server/node_modules/piscina/package.json apps/server/node_modules/piscina/LICENSE \
      apps/server/node_modules/piscina/dist /rootfs/app/node_modules/piscina/; \
    find /rootfs/app/node_modules/piscina -name '*.map' -o -name '*.d.ts' | xargs rm -f; \
    cp -r apps/web/dist /rootfs/app/web; \
    cp LICENSE /rootfs/app/LICENSE; \
    mv /rootfs/app/dist/THIRD_PARTY_LICENSES.txt /rootfs/app/THIRD_PARTY_LICENSES.txt; \
    chown -R 0:0 /rootfs; \
    chmod -R u=rwX,go=rX /rootfs

# ---------------------------------------------------------------------------------------------------------------
FROM ${RUNTIME_IMAGE}

ARG SOURCE_URL=""
LABEL org.opencontainers.image.title="tooly" \
      org.opencontainers.image.description="Developer utilities that run in the browser, with an optional server API" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="${SOURCE_URL}"

COPY --from=build /rootfs/app /app
WORKDIR /app

# WEB_ROOT is explicit because the default is computed relative to a source checkout.
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    WEB_ROOT=/app/web

# Numeric so that Kubernetes `runAsNonRoot` can verify it without resolving a name.
USER 65532:65532
EXPOSE 8080

# No HEALTHCHECK: the image has no shell or curl. Probe GET /healthz from the orchestrator (see docs/docker.md).
# CMD names only the script: it relies on the base image's ENTRYPOINT being the node binary, as it is in the
# distroless nodejs images. With another base (for example node:24-bookworm-slim) override the entrypoint, because its
# default one would try to execute dist/main.js as a command.
CMD ["dist/main.js"]
