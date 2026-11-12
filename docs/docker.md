# Running the container image

The image is built from `docker/Dockerfile`: a build stage (`node:24-bookworm-slim`) compiles the web app and bundles
the server, and the runtime stage (`gcr.io/distroless/nodejs24-debian12:nonroot`) holds only the result. It has no
shell, no package manager and no `.ts` sources. Both base images are referenced by digest.

## Build and run

```sh
podman build -f docker/Dockerfile -t tooly:dev .        # or: docker build -f docker/Dockerfile -t tooly:dev .
podman run --rm -p 127.0.0.1:8080:8080 tooly:dev
```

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

## What the image changes

| Setting | In the image | Why |
| --- | --- | --- |
| `WEB_ROOT` | `/app/web` | The built-in default is computed relative to a source checkout and would be wrong here. |
| `HOST`, `PORT` | `0.0.0.0`, `8080` | Reachable through the published port. |
| `NODE_ENV` | `production` | |
| User | `65532:65532` | Numeric, so Kubernetes `runAsNonRoot` can verify it. |

If `WEB_ROOT` points at a missing directory the server logs `web build not found at <path>; serving API only` and
answers 404 for pages. If it points at a directory without `index.html` the server logs `invalid web build` and exits
with code 1 (verified in the image).

## Read-only, rootless, arbitrary user

The server writes nothing to disk, so no volume and no `tmpfs` is needed. It was run with `--read-only` (including
`--read-only-tmpfs=false`, which leaves `/tmp` read-only as well), `--cap-drop ALL`,
`--security-opt no-new-privileges` and `--user 12345:12345`, and also with the default user. Files under `/app` are
owned by root and are not writable by the runtime user. This makes the image suitable for OpenShift-style platforms
that assign a random user ID.

## Health check

The image has no `HEALTHCHECK` instruction because there is no shell or `curl` to run one. Probe
`GET /healthz` (it is at the root even when `BASE_PATH` is set, and is exempt from `ALLOWED_HOSTS`) from the
orchestrator, for example a Kubernetes `httpGet` probe on port 8080. `docker/compose.yml` uses the image's own node
binary instead:

```yaml
test: [CMD, /nodejs/bin/node, -e, "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
```

## Shutdown

The server is PID 1. On `SIGTERM` or `SIGINT` it stops accepting connections, closes idle ones, closes the worker pool
and exits with code 0; a 10 second timer forces exit code 1 if that takes longer. `podman stop` therefore returns
immediately, well before its own kill timeout.

## Behind a reverse proxy under a sub-path

Set `BASE_PATH=/tools` (and `TRUST_PROXY=1`, `ALLOWED_HOSTS=<your host>`) and have the proxy pass the path through
unchanged; the API and internal routes live under the same prefix, for example `/tools/api/docs`. The placeholder
base path baked into the web build is rewritten by the server at start-up, so the same image serves any prefix. See
"Behind a reverse proxy" in [Configuration](configuration.md) for the header rules.

## What is in the image

`/app` contains `dist/` (the server and worker bundles), `package.json`, `node_modules/piscina` (the only package that
stays outside the bundle, because it starts its own bootstrap file in each worker thread), `vendor/scalar/` (the API
documentation viewer with its licence), `web/` (the static site), `LICENSE` and `THIRD_PARTY_LICENSES.txt` (the
licence texts of every package that is bundled). Everything else is bundled into `dist/`, so there is no dependency
tree to patch separately: rebuild the image to pick up updates.

## Refreshing the base image digests

The digests are the multi-arch image indexes, so amd64 and arm64 builds both resolve:

```sh
podman pull docker.io/library/node:24-bookworm-slim
podman image inspect --format '{{.Digest}}' docker.io/library/node:24-bookworm-slim
podman manifest inspect docker.io/library/node@sha256:<digest>   # mediaType ...image.index..., amd64 and arm64 listed
```

Repeat for `gcr.io/distroless/nodejs24-debian12:nonroot`, update the `NODE_IMAGE` and `RUNTIME_IMAGE` defaults in
`docker/Dockerfile`, build, run the checks above and commit the new digests.
