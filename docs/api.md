# HTTP API

Every tool mode that is allowed to run on the server is available as one HTTP call. The API is off by default; turn
it on with `API_ENABLED=true` (see [configuration.md](configuration.md)). All examples on this page were run against
a local server started like this, and their output is pasted unchanged:

```sh
HOST=127.0.0.1 PORT=18080 API_ENABLED=true \
  API_TOKENS=1ed36168586d881b6cb9e5ea89f6458c3b89706ec6cf8511edf5edb83ac03cb9 \
  node apps/server/src/main.ts
```

`1ed361...` is the SHA-256 of the throwaway token `d0c-example-token` (see "API tokens" in the configuration page for
how to make your own). The calls use `B=http://127.0.0.1:18080` and `T=d0c-example-token`.

## Route shape

```text
POST {BASE_PATH}/api/v1/<tool>/<mode>
```

`<tool>` and `<mode>` are the slug of the tool and the id of the mode, the same names the CLI uses (`tooly list`
prints them). The input fields are the fields of the mode's schema. One route exists per mode; with a valid token
(when `API_AUTH=token`, authentication runs first, so a missing or wrong token gets 401 before anything else), any other
method on the route answers 405 with `Allow: POST`, and an unknown tool or mode answers 404.

Modes that run on the server (the DNS lookup) are served only when `SERVER_TOOLS=true`. A tool listed in
`TOOLS_DISABLED` answers 404 `disabled`.

(The path `/internal/tools/...` is what the web UI uses for server tools. It is not a public API: it has no token and
accepts same-origin browser requests only.)

## Authentication

With `API_AUTH=token` (the default) send the token as a bearer credential:

```text
Authorization: Bearer <token>
```

A missing, malformed or wrong token gets the same answer, so nothing tells an attacker which part was wrong:

```sh
curl -si -X POST $B/api/v1/codec/encode -H 'Content-Type: application/json' -d '{"codec":"base64","text":"hello"}'
```

```text
HTTP/1.1 401 Unauthorized
content-type: application/problem+json
www-authenticate: Bearer realm="tooly"
ratelimit-limit: 300
ratelimit-remaining: 296
...

{"type":"urn:tooly:problem:unauthorized","title":"Unauthorized","status":401,"detail":"Authentication is required."}
```

Repeated failures from one client address are throttled (10 per minute, per process); after that even a correct token
gets 429 until the minute has passed:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 20
...

{"type":"urn:tooly:problem:rate-limited","title":"Too many requests","status":429,"detail":"Too many failed authentication attempts; slow down."}
```

With `API_AUTH=none` no token is needed or checked. Only use that behind an authenticating proxy.

## JSON modes

Send a JSON object and the header `Content-Type: application/json`. The result is a JSON object.

```sh
curl -si -X POST $B/api/v1/codec/encode \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -d '{"codec":"base64","text":"hello"}'
```

```text
HTTP/1.1 200 OK
cache-control: no-cache
content-type: application/json
ratelimit-limit: 60
ratelimit-remaining: 59
x-request-id: a55bb1a3-3965-4892-87da-29bdbd24d7e3
...

{"text":"aGVsbG8="}
```

A mode that handles secrets (every JWT mode, for example) answers with `Cache-Control: no-store` instead of `no-cache`:

```sh
curl -si -X POST $B/api/v1/jwt/sign \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -d '{"payload":{"sub":"1"},"alg":"HS256","key":"example-secret-do-not-use"}'
```

```text
HTTP/1.1 200 OK
cache-control: no-store
...

{"token":"eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.VjXOta_r_kcSNiGR4Hv4OEEmU0Abo75qT4NRhUQl9B8"}
```

Remember that an API call sends its input, keys included, to the server (see
[security-model.md](security-model.md)).

## Binary modes

Fields that hold bytes (marked as binary in the mode) can be sent three ways, and a binary result is returned as the
raw file.

**Raw body.** `Content-Type: application/octet-stream`; the body is the bytes, and the other fields are query
parameters:

```sh
printf 'hello' > hello.bin
curl -s -X POST "$B/api/v1/file-base64/encode?mime=text/plain&dataUri=true" \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/octet-stream' --data-binary @hello.bin
```

```text
{"text":"data:text/plain;base64,aGVsbG8="}
```

**Multipart form.** One file part named after the binary field (`data` here); the other fields are form fields:

```sh
curl -s -X POST $B/api/v1/file-base64/encode -H "Authorization: Bearer $T" -F data=@hello.bin -F mime=text/plain
```

```text
{"text":"aGVsbG8="}
```

**JSON with Base64.** In a JSON body, the binary field is a standard Base64 string.

**Body size.** Every request body is at most `MAX_BODY_BYTES` (1,048,576 bytes by default); a larger one gets 413
`payload-too-large` before the tool runs. Two tools take more than that in the web UI and the CLI. `pdf-signature`
checks files up to 10 MiB: set `MAX_BODY_BYTES=11534336` (11 MiB) to accept them as a raw or multipart body (a JSON
body carries the file as Base64, a third larger). `encrypt` decrypts ciphertexts of up to 4,100,000 characters, so the
ciphertext of an ASCII text over about 786,000 characters needs a raised `MAX_BODY_BYTES` too. The limit applies to
every route, so raise it only as far as you need. See [configuration.md](configuration.md).

```sh
curl -s -X POST $B/api/v1/pdf-signature/check -H "Authorization: Bearer $T" \
  -H 'Content-Type: application/octet-stream' --data-binary @signed.pdf
```

**Binary results.** A mode that produces a file answers with the bytes, not JSON. The content type comes from the
result's MIME type when it is well formed (otherwise `application/octet-stream`), and the response is always an
attachment with a sandboxing policy:

```sh
curl -si -X POST $B/api/v1/file-base64/decode \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -d '{"text":"data:text/plain;base64,aGVsbG8="}'
```

```text
HTTP/1.1 200 OK
cache-control: no-cache
content-disposition: attachment; filename="download"
content-security-policy: default-src 'none'; sandbox; frame-ancestors 'none'
content-type: text/plain
x-content-type-options: nosniff
...

hello
```

## Errors

Every error is `application/problem+json` (RFC 9457) with `type`, `title`, `status` and `detail`. The `type` is
`urn:tooly:problem:<code>`; the `detail` is fixed text and never echoes your input beyond what is shown below.

**400 `validation`**: the input does not match the mode's schema. `errors` lists the fields:

```sh
curl -si -X POST $B/api/v1/codec/encode \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"codec":"rot13","text":"hello"}'
```

```text
HTTP/1.1 400 Bad Request
content-type: application/problem+json
...

{"errors":[{"field":"codec","message":"expected (\"base64\" | \"base64url\" | \"url\" | \"html-entities\" | \"binary\" | \"unicode-escape\" | \"nato\")","rule":"one-of","expected":"base64, base64url, url, html-entities, binary, unicode-escape, nato"}],"type":"urn:tooly:problem:validation","title":"Invalid input","status":400,"detail":"The input is invalid."}
```

A message names what the schema expected and never the value received, on every mode: a request can carry a key
or a megabyte of text in any field. The CLI and the web app use the same structured data (`rule` and `expected`) but
not the same words: the API keeps the schema's own wording in `message` (above, `expected ("base64" | ...)`), the CLI
lists a picklist's values in plain words (`expected one of base64, base64url, ...`), and the web app words the failure
in the page's language from `rule` and `expected` ("Expected one of: ...").

Each entry also carries `rule` (`required`, `type`, `one-of`, `length`, `value`, `format` or `custom`) and, where the
schema states one, `expected`, so a client can word the failure in its own language. `message` stays the English text.

**422 `tool-error`**: the input has the right shape but the tool cannot process it. `code` is the tool's stable error
code, and `field` names the field when there is one:

```sh
curl -si -X POST $B/api/v1/codec/decode \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"codec":"base64","text":"a$b"}'
```

```text
HTTP/1.1 422 Unprocessable Entity
content-type: application/problem+json
...

{"code":"invalid-base64","type":"urn:tooly:problem:tool-error","title":"Tool error","status":422,"detail":"The input is not valid base64."}
```

All problem types:

| Status | `type` suffix | Meaning |
| --- | --- | --- |
| 400 | `validation` | Input does not match the schema (`errors` has the fields). |
| 401 | `unauthorized` | Missing or wrong token. Carries `WWW-Authenticate`. |
| 403 | `forbidden` | Cross-origin request to an internal route. |
| 404 | `not-found` | No such tool, mode or path. |
| 404 | `disabled` | The API, server tools or this tool is switched off. |
| 405 | `method-not-allowed` | Use POST. Carries `Allow: POST`. |
| 413 | `payload-too-large` | Body larger than `MAX_BODY_BYTES`. |
| 415 | `unsupported-media-type` | Wrong `Content-Type` for the mode. |
| 421 | `forbidden` | Host not in `ALLOWED_HOSTS`. |
| 422 | `tool-error` | The tool rejected the input; `code` says why (`output-too-large` when the result exceeds `MAX_OUTPUT_BYTES`). |
| 429 | `rate-limited` | Too many requests, failed authentications or concurrent heavy calls. Carries `Retry-After`. |
| 500 | `internal` | Unexpected failure; see the server log with the `X-Request-Id`. |
| 503 | `timeout` | The call exceeded `CALL_TIMEOUT_MS`. Carries `Retry-After: 5`. |
| 503 | `busy` | The worker pool is full. Carries `Retry-After: 2`. |

## Rate limits

Successful and most failed responses carry:

```text
ratelimit-limit: 60
ratelimit-remaining: 59
```

`RateLimit-Limit` is the quota per minute (`RATE_LIMIT_PER_MIN`) and `RateLimit-Remaining` what is left in the current
window. With token authentication the quota belongs to the token. Responses refused before the token check (such as the
401 above) report the flood guard in front of it, which allows five times the quota per client address. A 429 adds
`Retry-After` in seconds. The counters are per server process (see [configuration.md](configuration.md)).

## Documentation and OpenAPI

| URL | Content |
| --- | --- |
| `{BASE_PATH}/api/v1/openapi.json` | OpenAPI 3.1 document of every mode the server offers (server modes only when `SERVER_TOOLS=true`). |
| `{BASE_PATH}/api/docs` | Interactive reference (a vendored Scalar page, no third-party requests). |

Both are public, need no token, and are limited by the same per-client flood guard as the API. When `API_ENABLED` is
false they do not exist. The committed copy of the document is `apps/server/openapi.snapshot.json`; run
`pnpm openapi:write` after changing a tool, and a test fails while the two differ.

```sh
curl -s $B/api/v1/openapi.json | head -c 300
```

```text
{"openapi":"3.1.0","info":{"title":"Tooly API","version":"0.0.0","description":"Every Tooly tool mode as a JSON (or binary) HTTP call.","license":{"name":"MIT","identifier":"MIT"}},"tags":[{"name":"Codec","description":"Encode and decode text as Base64, Base64URL, URL, HTML entities, binary or Unico
```

The routes in this build (server modes excluded, as `SERVER_TOOLS` was off):

```text
/api/v1/codec/encode
/api/v1/codec/decode
/api/v1/file-base64/encode
/api/v1/file-base64/decode
/api/v1/format/convert
/api/v1/format/validate
/api/v1/id/generate
/api/v1/id/inspect
/api/v1/jwt/decode
/api/v1/jwt/verify
/api/v1/jwt/sign
```

## The same calls from the command line

The CLI uses the same tool definitions as the API, so every mode is available with the same names and fields. It
runs the tool on your machine and does not contact a server.

```sh
pnpm --filter @tooly/cli build
node packages/cli/dist/main.js list
```

```text
codec  Codec — Encode and decode text as Base64, Base64URL, URL, HTML entities, binary, Unicode escapes or NATO alphabet.
  encode  Encode
  decode  Decode
dns-lookup  DNS lookup — Look up A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV and PTR records for a hostname.
  lookup  Lookup (server)
...
```

| API | CLI |
| --- | --- |
| `POST /api/v1/codec/encode` with `{"codec":"base64","text":"hello"}` | `tooly codec encode --codec base64 --text hello` |
| JSON error `400 validation` | exit code 2 |
| JSON error `422 tool-error` | exit code 3 |

```sh
node packages/cli/dist/main.js codec encode --codec base64 --text hello
```

```text
aGVsbG8=
```

A tool error carries the same stable code as over HTTP (`invalid-base64`), and the exit codes are 0 ok, 2 usage or
validation error, 3 tool error, 1 anything else:

```sh
node packages/cli/dist/main.js codec encode --codec rot13 --text hello   # exit 2
```

```text
error [invalid-input]: the input is not valid
  --codec: expected one of base64, base64url, url, html-entities, binary, unicode-escape, nato
```

```sh
node packages/cli/dist/main.js codec decode --codec base64 --text 'a$b'   # exit 3
```

```text
error [invalid-base64]: The input is not valid base64.
```

Values can come from a file or from standard input, and legacy aliases work as commands:

```sh
printf hello | node packages/cli/dist/main.js codec encode --codec base64 --text -
node packages/cli/dist/main.js url-encoder --text 'a b&c'
node packages/cli/dist/main.js file-base64 encode --data @hello.bin --mime text/plain --dataUri true
```

```text
aGVsbG8=
a%20b%26c
data:text/plain;base64,aGVsbG8=
```

Number flags take plain decimals only (`12`, `-3.5`, `0.25`): no exponents, hex, signs like `+5`, leading zeros or
surrounding spaces. Anything else is passed on as text and rejected by the field's own check.

`tooly <tool> <mode> --help` shows every flag of a mode. The `dns-lookup` command reads `DNS_SERVERS` like the server
does.

## Result size

The server refuses results larger than `MAX_OUTPUT_BYTES` (default 8 MiB, strings plus binary bytes) with 422
`tool-error` and code `output-too-large`, even though the same input may succeed in the CLI or the browser, which have
no such cap. Example: `codec/encode` with `codec: binary` writes 9 characters per byte, so about 1 MB of text is
refused over the API and printed in full by `tooly codec encode`.

One limit applies on every surface: the format tool refuses a conversion whose written text could exceed 16,777,216
characters (`output-too-large`) before writing it. Indentation is written once per line, so a deeply nested document
of under 1 MB can expand to gigabytes at indent 8; use a smaller indent or minified JSON.

## What the API does not do

- It does not set CORS headers, so browsers on other origins cannot call it. Call it from servers and scripts.
- It has no pagination, sessions or streaming: one request, one result.
- Request and response bodies are never logged.
