# Running the container image

The image is built from `docker/Dockerfile`: a build stage (`node:24-bookworm-slim`) compiles the web app and bundles
the server, and the runtime stage (`gcr.io/distroless/nodejs24-debian12:nonroot`) holds only the result. It has no
shell, no package manager and no `.ts` sources.

**Status of the base images.** The build image is pinned by digest. The distroless runtime image is **not yet pinned**:
its registry could not be reached when the Dockerfile was written, so the `RUNTIME_IMAGE` default is the tag only. The
build therefore refuses to run unless you either pin it or pass `--build-arg ALLOW_UNPINNED_RUNTIME=1` (which prints a
warning and is meant for local experiments only). To pin it, see "Refreshing the base image digests" below.

**Verification status.** Everything in this guide that describes a running container (read-only and arbitrary-UID
runs, `podman stop` timing, the invalid-web-build exit, image contents and size, the compose health check) was
verified on a stand-in: the same build with `node:24-bookworm-slim` as the runtime stage and `--entrypoint node`.
A run on the real distroless image is still pending; statements below are marked where they depend on it.

## Verify a build

`docker/verify.sh <image>` runs the checks this guide describes (read-only, no capabilities, arbitrary user,
`/healthz`, base-path rewrite, alias redirect, cache headers, API docs, a worker-pool call, a DNS lookup answered by a
local stub, stop time). CI runs it on every build; see [ci.md](ci.md).

## Build and run

```sh
# until RUNTIME_IMAGE is pinned by digest, add: --build-arg ALLOW_UNPINNED_RUNTIME=1
podman build -f docker/Dockerfile -t tooly:dev .        # or: docker build -f docker/Dockerfile -t tooly:dev .
podman run -d --name tooly --restart unless-stopped -p 127.0.0.1:8080:8080 tooly:dev
```

Run the container with a restart policy, as here and in the compose file (see [Memory](#memory) for why).
`--restart` cannot be combined with `--rm`; remove the container with `podman rm -f tooly`.

The web app is then at <http://127.0.0.1:8080/>. Server features are off by default; switch them on with the
environment variables in [Configuration](configuration.md), for example `-e API_ENABLED=true -e API_TOKENS=<sha256>`.
Publish the port on `127.0.0.1` unless a reverse proxy or firewall protects it: the server speaks plain HTTP.

`--build-arg SOURCE_URL=<repository url>` fills the `org.opencontainers.image.source` label (empty by default).

## Compose

```sh
docker compose -f docker/compose.yml up --build
```

`docker/compose.yml` runs the image read-only, with all capabilities dropped, `no-new-privileges`, a memory and
process limit, and the port bound to loopback. Put `API_TOKENS` (SHA-256 hashes) in an env file and enable the
`env_file` line; do not write it into the compose file.

### Memory

The compose file sets `WORKER_THREADS=2` and `mem_limit: 1g`. The two are sized together:

| Part | Budget |
| --- | --- |
| Each worker thread: 256 MB JavaScript heap limit, plus young generation, code and memory outside the heap | about 300 MB |
| Main thread: the loaded web build, in-flight request bodies (up to `MAX_BODY_BYTES` each), the server itself | about 250 MB |
| Total for 2 threads | about 850 MB, so `1g` |

Measured on the source server: repeated bursts of 1 MB format calls peaked at about 650 MB RSS with 2 threads and
about 1 GB with the server default of 4. If you raise `WORKER_THREADS`, raise `mem_limit` by about 300 MB per
thread; with 1 CPU more threads add no throughput. With 2 threads `MAX_HEAVY_PER_CLIENT` defaults to 1, so one caller
cannot occupy both.

The worker heap limit (`maxOldGenerationSizeMb: 256`) bounds JavaScript objects only. It does not bound memory
outside the heap, such as `ArrayBuffer` and `Buffer` contents (binary input and output) and external string data,
and the process keeps freed memory for reuse rather than returning it to the system at once. Leave headroom above
the arithmetic rather than tuning `mem_limit` to the measured peak.

A restart policy is required (`restart: unless-stopped` in the compose file, `--restart unless-stopped` with
`podman run` or `docker run`). The heap limit ends a worker thread whose heap grows step by step, and the pool
replaces it. But a single allocation larger than the heap has left (a backing store of a hundred million elements,
say) fails in V8 as a fatal out-of-memory error that ends the whole process, every in-flight request with it, not
only the thread. The tools bound what they allocate (every input is bounded; a tool whose output can outgrow its input
bound checks the size against `MAX_WRITTEN_LENGTH`, before it writes for most of them and after it has built the
result for the SQL formatter and the text diff; and the math evaluator holds scalars only), and no input that reaches
such an allocation is known; the restart policy is the backstop if one is ever found.

## What the image changes

| Setting | In the image | Why |
| --- | --- | --- |
| `WEB_ROOT` | `/app/web` | The built-in default is computed relative to a source checkout and would be wrong here. |
| `HOST`, `PORT` | `0.0.0.0`, `8080` | Reachable through the published port. |
| `NODE_ENV` | `production` | |
| User | `65532:65532` | Numeric, so Kubernetes `runAsNonRoot` can verify it. |

If `WEB_ROOT` points at a missing directory the server logs `web build not found at <path>; serving API only` and
answers 404 for pages. If it points at a directory without `index.html` the server logs `invalid web build` and exits
with code 1 (verified on the stand-in; distroless run pending).

## Read-only, rootless, arbitrary user

The server writes nothing to disk, so no volume and no `tmpfs` is needed. On the stand-in (distroless run pending) it
was run with `--read-only` (including
`--read-only-tmpfs=false`, which leaves `/tmp` read-only as well), `--cap-drop ALL`,
`--security-opt no-new-privileges` and `--user 12345:12345`, and also with the default user. Files under `/app` are
owned by root and are not writable by the runtime user. This makes the image suitable for OpenShift-style platforms
that assign a random user ID.

## Health check

The image has no `HEALTHCHECK` instruction because there is no shell or `curl` to run one. Probe
`GET /healthz` (it is at the root even when `BASE_PATH` is set, and is exempt from `ALLOWED_HOSTS`) from the
orchestrator, for example a Kubernetes `httpGet` probe on port 8080. `docker/compose.yml` uses the image's own node
binary instead (if you change `PORT`, change the port in that URL too). The command was verified with the stand-in's
node binary (`/usr/local/bin/node`); the `/nodejs/bin/node` path used in the compose file is the distroless location
and is unverified until the distroless run:

```yaml
test: [CMD, /nodejs/bin/node, -e, "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
```

## Shutdown

The server is PID 1. On `SIGTERM` or `SIGINT` it stops accepting connections, closes idle ones, closes the worker pool
and exits with code 0; a 10 second timer forces exit code 1 if that takes longer. `podman stop` therefore returns
immediately, well before its own kill timeout (0.18 s with exit code 0 on the stand-in; distroless run pending).

## Behind a reverse proxy under a sub-path

Set `BASE_PATH=/tools` (and `TRUST_PROXY=1`, `ALLOWED_HOSTS=<your host>`) and have the proxy pass the path through
unchanged; the API and internal routes live under the same prefix, for example `/tools/api/docs`. The placeholder
base path baked into the web build is rewritten by the server at start-up, so the same image serves any prefix. See
"Behind a reverse proxy" in [Configuration](configuration.md) for the header rules.

## What is in the image

`/app` contains `dist/` (the server and worker bundles), `package.json`, `node_modules/piscina` (the only package that
stays outside the bundle, because it starts its own bootstrap file in each worker thread), `vendor/scalar/` (the API
documentation viewer with its licence), `web/` (the static site), `LICENSE` and `THIRD_PARTY_LICENSES.txt`. Everything
else is bundled into `dist/`, so there is no dependency tree to patch separately: rebuild the image to pick up updates.
On the stand-in, `/app` is 7.7 MB; the total image size on distroless has not been measured.

`THIRD_PARTY_LICENSES.txt` is written by the bundler during the server build from the modules it actually inlined,
including those that arrive through the workspace packages `@tooly/core` and `@tooly/tools`, plus piscina (copied) and a
pointer to the vendored Scalar licence. The build fails, naming the package, if an inlined package has an unknown,
missing or disallowed licence (allowed: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0,
BlueOak-1.0.0, Unlicense; for an SPDX `OR` expression one allowed side is enough) or ships no licence text.

The static site has a notice of its own, `/app/web/THIRD_PARTY_LICENSES.txt`, served under the base path and linked
from every page's footer. The web build writes it with the same generator (`scripts/lib/licenses/`, which is why the
image build copies that directory) from the packages of every client and worker chunk, plus the packages whose output
reaches the browser without a module (Astro's inline scripts, the Tailwind and daisyUI stylesheet), and fails on the
same conditions. Its build check also fails when the file is missing, when a library of the build has no section in
it, or when a section has no licence text.

One narrow exception exists for a package that declares an allowed licence but ships no licence text:
`scripts/lib/licenses/licenseFallbacks.ts` lists reviewed entries (exact package name and version, the declared
licence, the copyright line from the package's own author field, and a reason). tooly then writes the standard MIT text
with that copyright line and states in the section that tooly supplied it. The entry applies only while name, exact
version and declared licence all match and the package still ships no text; an entry whose package is no longer
bundled, whose version changed or whose package now ships its own text fails the build by name, so every upgrade of
such a package is looked at again. There are no wildcards or version ranges, and a package without an entry still
fails. This is separate from `scripts/license-exceptions.json`, which governs which licences `pnpm licenses:check`
accepts.

In particular the exception that `scripts/license-exceptions.json` makes for `argparse` (Python-2.0; sql-formatter's
command-line-only dependency) does not apply here: if argparse were ever bundled into the server, this check would
fail the build naming it (`src/test/licenses.test.ts` pins that).

## Refreshing the base image digests

The digests are the multi-arch image indexes, so amd64 and arm64 builds both resolve:

```sh
podman pull docker.io/library/node:24-bookworm-slim
podman image inspect --format '{{.Digest}}' docker.io/library/node:24-bookworm-slim
podman manifest inspect docker.io/library/node@sha256:<digest>   # mediaType ...image.index..., amd64 and arm64 listed
```

Repeat for `gcr.io/distroless/nodejs24-debian12:nonroot` (this is the step that is still outstanding for the runtime
image: set `RUNTIME_IMAGE` to `gcr.io/distroless/nodejs24-debian12:nonroot@sha256:<index digest>`), update the `NODE_IMAGE` and `RUNTIME_IMAGE` defaults in
`docker/Dockerfile`, build, run the checks above and commit the new digests.
