# Continuous integration

The workflow is `.github/workflows/ci.yml`. It runs on every pull request and on pushes to `main`, never on
`pull_request_target`, and uses no secrets. Multi-arch image publishing belongs to the release workflow (Milestone 4).

## What each job guards

| Job | Guards | Reproduce locally |
| --- | --- | --- |
| `check` (Node 24 and 26) | exact dependency pins, lint, formatting, types, unit tests, the production build and its CSP/HTML checks | `pnpm pins:check && pnpm --filter @tooly/web run paraglide && pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build` |
| `licenses` | production dependencies of every workspace package are on the licence allowlist; the vendored Scalar bundle has a licence file and a declared allowed licence | `pnpm licenses:check` |
| `audit` | no known HIGH or CRITICAL advisory in production dependencies (the lockfile only; vendored Scalar is not covered, review it when you run `pnpm vendor:scalar`) | `pnpm audit --prod --audit-level high` |
| `openapi` | `apps/server/openapi.snapshot.json` is current; on pull requests, no breaking change against the base branch's snapshot (oasdiff) | `pnpm openapi:write && git diff --exit-code apps/server/openapi.snapshot.json` |
| `secrets` | no secret in the history (gitleaks), with a path-limited allowlist in `.gitleaks.toml` | `gitleaks git --config .gitleaks.toml .` |
| `e2e` | the Playwright suite against the built app, on Playwright's own Chromium | `pnpm --filter @tooly/e2e exec playwright install --with-deps chromium && pnpm e2e` |
| `image` | every base image is pinned by digest; the image builds, runs read-only as an arbitrary user and passes `docker/verify.sh`; Trivy finds no fixable HIGH or CRITICAL vulnerability in it and no HIGH or CRITICAL misconfiguration in `docker/` | `pnpm dockerfile:check`, `docker build -f docker/Dockerfile -t tooly:ci .`, `docker/verify.sh tooly:ci` |

`pnpm licenses:check` lets a few build-time-only packages through (sharp-libvips, lightningcss, jco: LGPL, MPL or a
`WITH` exception, none of them in the image). They are listed, each with its reason, in
`scripts/license-exceptions.json`; an exception matches one package name and one licence, so a new package with the
same licence still fails. Anything shipped in the image has to be on the plain allowlist, which the image build also
enforces.

## The `image` job is red on purpose today

`docker/Dockerfile` has no digest for the distroless runtime image, because its registry could not be reached when the
file was written. `pnpm dockerfile:check` fails on that, and so does the job. Do not set `ALLOW_UNPINNED_RUNTIME` in CI.
To fix it, resolve the multi-arch index digest as described in [docker.md](docker.md) and append
`@sha256:<digest>` to the `RUNTIME_IMAGE` default.

## How the pipeline protects itself

- Every action is pinned to a full commit SHA with the version in a comment. The only other `uses:` are the local
  composite actions in `.github/actions`.
- Tools that are downloaded (oasdiff, gitleaks, Trivy) are pinned by version and by the SHA-256 of the release archive,
  which `.github/actions/install-binary` verifies before unpacking. Nothing is piped into a shell.
- The workflow has `contents: read` and no job asks for more. Checkout drops the token (`persist-credentials: false`).
- Nothing from the event is interpolated into a script; branch names reach scripts through `env:`.
- pnpm comes from the `packageManager` field (installed with npm at exactly that version), dependencies from
  `pnpm install --frozen-lockfile`. The one-day release-age gate and the build-script denials are pnpm defaults and no
  flag relaxes them.
- The dependency cache is restored on every run but saved only by a push to `main`, so a pull request, including one
  from a fork, cannot write a cache that `main` later reads. The key is the lockfile hash, and pnpm verifies the store
  against the lockfile's integrity values.
- Superseded pull-request runs are cancelled; every job has a timeout.

## Refreshing pins

**An action.** Resolve the tag (use the line ending in `^{}` if there is one, because that is the commit of an annotated
tag), then replace the SHA and the version comment everywhere the action appears:

```sh
git ls-remote https://github.com/actions/checkout 'refs/tags/v7.0.1' 'refs/tags/v7.0.1^{}'
```

Dependabot proposes these updates weekly (`.github/dependabot.yml`); it also covers the composite actions. Read the
diff of the action between the two versions before merging.

**A downloaded tool** (oasdiff, gitleaks, Trivy). Dependabot does not see these. Pick the release, copy the SHA-256 that
GitHub publishes for the asset, and change the version, URL and checksum together in `ci.yml`:

```sh
gh api repos/aquasecurity/trivy/releases/tags/v0.76.2 --jq '.assets[] | select(.name | test("Linux-64bit.tar.gz$")) | {name, digest}'
```

**A Docker image.** `docker/Dockerfile` pins by digest of the multi-arch index (see [docker.md](docker.md)).
Dependabot's Docker support reads `FROM` lines only, not the `ARG ..._IMAGE` defaults used here, so refresh the digests
by hand and run `pnpm dockerfile:check`.

**Dependencies.** All `package.json` specifiers are exact versions (`pnpm pins:check` fails on `^`, `~`, ranges and
tags). Pin a new dependency to the version the lockfile resolves.

## Never run on a runner yet

The jobs were written and checked here but have not run on GitHub. See the task report for the list of things that can
fail on the first run: the Linux Playwright run, `docker/verify.sh` against a real container, the oasdiff comparison
of an OpenAPI 3.1 document, the Trivy database download, and the archive layouts the install action expects.
