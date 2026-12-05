#!/usr/bin/env bash
# Verifies a built tooly image the way the container guide (docs/docker.md) describes it. Used by the `image` job in
# .github/workflows/ci.yml; runs the same way locally.
#
#   docker/verify.sh <image>                    run the full check against an image
#   docker/verify.sh --http-only <base-url>     only the HTTP assertions, against a server you started yourself
#                                               (BASE_PATH=/tools, API_ENABLED=true, API_AUTH=none, SERVER_TOOLS=true,
#                                               DNS_SERVERS pointing at tests/e2e/support/dnsStub.ts)
#
# CONTAINER_CLI selects the engine (default: docker; podman works the same way).
#
# No real DNS is used: the DNS lookup is answered by tests/e2e/support/dnsStub.ts, which runs in a helper container
# that the tooly container shares a network namespace with, so 127.0.0.1:4313 is the stub for both of them.
set -euo pipefail

CLI="${CONTAINER_CLI:-docker}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# An arbitrary, unprivileged user: the image must not depend on the UID it was built for.
RUN_UID="12345:12345"
STUB_PORT=4313
BASE_PATH_UNDER_TEST="/tools"
# Within the limit of `stop`'s own timeout (10 s): the server is PID 1 and must handle SIGTERM itself.
MAX_STOP_SECONDS=5

log() { printf '[verify] %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { printf '[verify] %s FAIL: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; exit 1; }

# curl with a hard time limit; -f is not used because several checks assert on a non-2xx status.
fetch() { curl --silent --show-error --max-time 10 "$@"; }

status_of() { fetch --output /dev/null --write-out '%{http_code}' "$@"; }

assert_status() {
  local expected="$1" label="$2"
  shift 2
  local actual
  actual="$(status_of "$@")" || fail "$label: request failed"
  [ "$actual" = "$expected" ] || fail "$label: expected HTTP $expected, got $actual"
  log "ok: $label (HTTP $actual)"
}

verify_http() {
  local base="$1"
  # /healthz is at the root even when BASE_PATH is set, so the origin is the URL without the base path.
  local origin="${base%"$BASE_PATH_UNDER_TEST"}"

  assert_status 200 "/healthz" "$origin/healthz"

  local home
  home="$(fetch "$base/")" || fail "GET $base/ failed"
  [ -n "$home" ] || fail "GET $base/ returned an empty body"
  # The build ships a placeholder base path that the server rewrites at start-up; any left over would be a broken link.
  if printf '%s' "$home" | grep -q '__TOOLY_BASE__'; then fail "the home page under $BASE_PATH_UNDER_TEST/ still contains __TOOLY_BASE__"; fi
  printf '%s' "$home" | grep -q "$BASE_PATH_UNDER_TEST/_astro/" || fail "the home page references no asset under $BASE_PATH_UNDER_TEST/_astro/"
  log "ok: home page has no base-path placeholder"

  local codec_page
  codec_page="$(fetch "$base/codec")" || fail "GET $base/codec failed"
  if printf '%s' "$codec_page" | grep -q '__TOOLY_BASE__'; then fail "$base/codec still contains __TOOLY_BASE__"; fi

  # A legacy alias answers with a permanent redirect to the tool.
  local headers
  headers="$(fetch --head "$base/url-encoder")" || fail "HEAD $base/url-encoder failed"
  printf '%s' "$headers" | head -n 1 | grep -q ' 308' || fail "alias /url-encoder is not a 308: $(printf '%s' "$headers" | head -n 1)"
  printf '%s' "$headers" | grep -qi "^location: $BASE_PATH_UNDER_TEST/codec?" || fail "alias /url-encoder does not redirect to $BASE_PATH_UNDER_TEST/codec"
  log "ok: alias redirects with 308"

  # Hashed assets are cached for a year.
  local asset
  # sed reads to the end where `head -n 1` would close the pipe early: with many matches, grep then dies of SIGPIPE and
  # pipefail ends the script.
  asset="$(printf '%s' "$home" | grep -o "$BASE_PATH_UNDER_TEST/_astro/[^\"' )]*\\.js" | sed -n '1p')"
  [ -n "$asset" ] || fail "no script asset found in the home page"
  headers="$(fetch --head "$origin$asset")" || fail "HEAD $asset failed"
  printf '%s' "$headers" | grep -qi '^cache-control: public, max-age=31536000, immutable' || fail "$asset is not served as immutable"
  log "ok: hashed asset is immutable"

  assert_status 200 "API reference" "$base/api/docs"

  # `codec` is a heavy mode, so this call goes through the worker-thread pool.
  local encoded
  encoded="$(fetch --request POST --header 'Content-Type: application/json' \
    --data '{"codec":"base64","text":"hello"}' "$base/api/v1/codec/encode")" || fail "codec/encode request failed"
  printf '%s' "$encoded" | grep -q 'aGVsbG8=' || fail "codec/encode did not return base64 of 'hello': $encoded"
  log "ok: worker-pool call (codec/encode)"

  # Answered by the local stub, never by the real example.com.
  local answer
  answer="$(fetch --request POST --header 'Content-Type: application/json' \
    --data '{"name":"example.com","types":["A"]}' "$base/api/v1/dns-lookup/lookup")" || fail "dns-lookup request failed"
  printf '%s' "$answer" | grep -q '93.184.216.34' || fail "dns-lookup did not return the stub's address: $answer"
  log "ok: DNS lookup answered by the local stub"
}

if [ "${1:-}" = "--http-only" ]; then
  [ -n "${2:-}" ] || fail "usage: $0 --http-only <base-url, ending in $BASE_PATH_UNDER_TEST>"
  verify_http "${2%/}"
  log "all HTTP checks passed"
  exit 0
fi

IMAGE="${1:-}"
[ -n "$IMAGE" ] || fail "usage: $0 <image> | --http-only <base-url>"
command -v "$CLI" >/dev/null || fail "$CLI is not installed (set CONTAINER_CLI)"

# The helper runs the stub with the same Node image that builds tooly, so no extra image is introduced. It is read
# from the Dockerfile rather than copied here so the two cannot drift apart.
NODE_IMAGE="$(sed -n 's/^ARG NODE_IMAGE=//p' "$REPO_ROOT/docker/Dockerfile" | head -n 1)"
[ -n "$NODE_IMAGE" ] || fail "could not read the NODE_IMAGE default from docker/Dockerfile"

SUFFIX="$$"
STUB="tooly-verify-stub-$SUFFIX"
APP="tooly-verify-app-$SUFFIX"

cleanup() {
  local code=$?
  "$CLI" rm --force "$APP" "$STUB" >/dev/null 2>&1 || true
  exit "$code"
}
trap cleanup EXIT
# Ctrl-C or a CI cancellation: exit (which runs the EXIT trap) with the conventional code instead of leaving containers.
trap 'exit 130' INT TERM

# The image needs no writable /tmp: the server writes nothing to disk. Docker leaves /tmp read-only under --read-only,
# whereas podman mounts a tmpfs there unless told not to, so podman is told not to; both engines then test the same
# thing, and a build that starts writing to /tmp fails here instead of in production.
READ_ONLY=(--read-only)
case "$(basename "$CLI")" in podman*) READ_ONLY+=(--read-only-tmpfs=false) ;; *) ;; esac

log "starting the DNS stub ($NODE_IMAGE)"
# The published port belongs to the helper because the tooly container joins its network namespace. It is bound to
# the loopback interface, so nothing outside this machine can reach either container.
"$CLI" run --detach --name "$STUB" "${READ_ONLY[@]}" --cap-drop ALL --security-opt no-new-privileges \
  --user "$RUN_UID" --publish "127.0.0.1::8080" \
  --volume "$REPO_ROOT:/repo:ro" --workdir /repo \
  "$NODE_IMAGE" node tests/e2e/support/dnsStub.ts >/dev/null

# The stub answers on 127.0.0.1:$STUB_PORT once it prints its "listening" line; starting tooly earlier would race it.
stub_ready=""
for _ in $(seq 1 30); do
  if [ "$("$CLI" inspect --format '{{.State.Running}}' "$STUB")" != "true" ]; then break; fi
  if "$CLI" logs "$STUB" 2>&1 | grep -q 'listening on'; then stub_ready=yes; break; fi
  sleep 1
done
if [ -z "$stub_ready" ]; then
  "$CLI" logs "$STUB" >&2 || true
  fail "the DNS stub did not become ready within 30 seconds"
fi

log "starting $IMAGE: read-only, all capabilities dropped, no-new-privileges, uid $RUN_UID"
"$CLI" run --detach --name "$APP" --network "container:$STUB" \
  "${READ_ONLY[@]}" --cap-drop ALL --security-opt no-new-privileges --user "$RUN_UID" \
  --env "BASE_PATH=$BASE_PATH_UNDER_TEST" --env API_ENABLED=true --env API_AUTH=none --env SERVER_TOOLS=true \
  --env "DNS_SERVERS=127.0.0.1:$STUB_PORT" --env LOG_LEVEL=warn \
  "$IMAGE" >/dev/null

HOST_PORT="$("$CLI" port "$STUB" 8080/tcp | head -n 1 | sed 's/.*://')"
[ -n "$HOST_PORT" ] || fail "no published port for the container"
BASE="http://127.0.0.1:$HOST_PORT"

log "waiting for /healthz on $BASE"
ready=""
for _ in $(seq 1 30); do
  if [ "$("$CLI" inspect --format '{{.State.Running}}' "$APP")" != "true" ]; then
    "$CLI" logs "$APP" >&2 || true
    fail "the container exited during start-up"
  fi
  if [ "$(status_of "$BASE/healthz" 2>/dev/null || true)" = "200" ]; then ready=yes; break; fi
  sleep 1
done
[ -n "$ready" ] || { "$CLI" logs "$APP" >&2 || true; fail "/healthz did not answer 200 within 30 seconds"; }

verify_http "$BASE$BASE_PATH_UNDER_TEST"

log "stopping the container (limit ${MAX_STOP_SECONDS}s)"
started="$(date +%s)"
"$CLI" stop --time 10 "$APP" >/dev/null
elapsed=$(($(date +%s) - started))
exit_code="$("$CLI" inspect --format '{{.State.ExitCode}}' "$APP")"
[ "$exit_code" = "0" ] || fail "the container exited with code $exit_code after SIGTERM, expected 0"
[ "$elapsed" -le "$MAX_STOP_SECONDS" ] || fail "stopping took ${elapsed}s, expected at most ${MAX_STOP_SECONDS}s"
log "ok: stopped in ${elapsed}s with exit code 0"

log "all checks passed"
