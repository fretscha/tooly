# Configuration

The server is configured with environment variables only. They are read once at start-up and validated together:
if anything is wrong, the server prints every problem (one per line) to stderr and exits with code 1. An empty value
is treated as unset. Values that may be secrets (for example a malformed `API_TOKENS` entry) are never echoed in
the error text.

Booleans accept `true`, `false`, `1` and `0` (any case). Integers must be plain base-10 digits within the range
shown.

## Reference

| Variable | Type | Default | Effect |
| --- | --- | --- | --- |
| `PORT` | integer 1-65535 | `8080` | TCP port to listen on. |
| `HOST` | IP address or `localhost` | `0.0.0.0` | Interface to listen on. Use `127.0.0.1` when a reverse proxy on the same machine is the only client. |
| `BASE_PATH` | path | empty (served at `/`) | Serve everything under this prefix, for example `/tools`. Segments may contain `A-Z a-z 0-9 . _ ~ -` only; a trailing slash is ignored. The prefix is part of every URL the server answers, so a reverse proxy must pass the path through unchanged (see below). |
| `API_ENABLED` | boolean | `false` | Turn on the public HTTP API (`/api/v1/...`) and its documentation (`/api/docs`). While it is off every `/api/*` path answers 404 `disabled`. |
| `API_AUTH` | `token` or `none` | `token` | `token`: every call to `/api/v1/<tool>/<mode>` needs `Authorization: Bearer <token>`. `none`: no authentication; only use this behind a proxy that authenticates. |
| `API_TOKENS` | comma-separated SHA-256 hex digests | empty | Hashes of the accepted API tokens (see "API tokens"). At least one is required when `API_ENABLED` is true and `API_AUTH` is `token`. |
| `SERVER_TOOLS` | boolean | `false` | Enable tool modes that run on the server (today: DNS lookup). Without it they are absent from the UI, the API and the OpenAPI document. |
| `TOOLS_DISABLED` | comma-separated tool slugs | empty | Switch these tools off: hidden in the UI, 404 `disabled` over the API. An unknown slug is a start-up error. Cannot be combined with `TOOLS_ENABLED`. |
| `TOOLS_ENABLED` | comma-separated tool slugs | empty (all tools) | Allow-list: every tool not listed is disabled. Cannot be combined with `TOOLS_DISABLED`. |
| `CUSTOM_LINKS` | JSON array | empty | Extra links in the page header: `[{"label":"Wiki","url":"https://wiki.example.com"}]`. At most 20 entries; `label` 1-40 characters; `url` an absolute `http:` or `https:` URL of at most 2048 characters without a user name or password. |
| `DEFAULT_LOCALE` | `en` or `de` | `en` | Language for visitors who have not chosen one. It redirects the root page only: with `de`, a first visit to `/` is redirected (302) to `/de/`; a tool page opened directly (`/format`) stays in English. |
| `MAX_BODY_BYTES` | integer 1-104857600 | `1048576` | Largest request body for API calls and internal tool calls. Larger bodies get 413. |
| `MAX_OUTPUT_BYTES` | integer 1024-104857600 | `8388608` | Largest result a call may return (strings plus binary bytes). Larger results get 422 `tool-error` with code `output-too-large`. |
| `CALL_TIMEOUT_MS` | integer 100-60000 | `5000` | Time limit of one tool call, also used as the DNS query timeout. On expiry the call answers 503 `timeout`. |
| `RATE_LIMIT_PER_MIN` | integer 1-100000 | `60` | Requests per minute per caller (see "Limits"). |
| `WORKER_THREADS` | integer 1-64 | `4` | Size of the worker pool that runs the modes a tool marks `heavy` (for example the codec on large inputs) off the main thread. Each thread may use about 300 MB (a 256 MB JavaScript heap limit plus memory outside it, which that limit does not bound); size the container memory to match (see [Docker: memory](docker.md#memory); `docker/compose.yml` uses 2 threads and 1 GB). |
| `MAX_HEAVY_PER_CLIENT` | integer 1-64 | `2` (the lower of 2 and `WORKER_THREADS` - 1, at least 1) | Heavy calls one caller may have in flight; more get 429. Must be lower than `WORKER_THREADS` (or 1 when `WORKER_THREADS` is 1), so one caller cannot fill the pool. |
| `ALLOWED_HOSTS` | comma-separated `host` or `host:port` | empty (not enforced) | Accept requests only for these Host values (exact match, lower-case). Others get 421. `/healthz` is exempt. Set it whenever `SERVER_TOOLS` is on (see "DNS rebinding"). |
| `TRUST_PROXY` | integer 0-10 | `0` | Number of reverse proxies in front of the server. See "Behind a reverse proxy". |
| `DNS_SERVERS` | `system` or comma-separated IPs, each with an optional port | `1.1.1.1,9.9.9.9` | Resolvers used by the DNS lookup tool. `system` uses the machine's resolver configuration. The CLI reads the same variable. **Warning:** with `system`, anyone who can reach the DNS tool (the web UI's internal route, or the API) can resolve internal names through the server's resolver, for example your intranet zone; use it only when every such user may see those names. |
| `WEB_ROOT` | directory | `apps/web/dist` next to the server package (`/app/web` in the container image) | The built web app to serve. If the directory does not exist the server logs a warning and serves the API only; if it exists but is not a valid build (no `index.html`, or over the size cap) the server stops. |
| `LOG_LEVEL` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` | `info` | Verbosity of the JSON log on stdout. |

The reference table is checked against `apps/server/src/config.ts` by a test
(`apps/server/src/test/configDocs.test.ts`), so a variable cannot be added or removed without updating this page.

**`MAX_BODY_BYTES` and large files.** The default of 1 MiB fits every tool's input except two, which take more in the
web UI and the CLI. `pdf-signature` checks PDFs up to 10 MiB: with `MAX_BODY_BYTES=11534336` (11 MiB) the API takes them
as a raw or multipart body; a JSON body carries the file as Base64 and needs about a third more. `encrypt` refuses with
413 the decryption of a ciphertext above about 1 MiB (an ASCII text over about 786,000 characters) unless the limit is
raised. The limit applies to every API and internal route, so raise it only as far as you need, together with the
`client_max_body_size` of a reverse proxy in front (see below).

## Compression and memory

The server compresses static files (text, JavaScript, JSON, SVG, XML above 1 KiB) with brotli or gzip, depending on
the browser's `Accept-Encoding`, and the API documentation bundle (about 5 MB) the same way. API responses are never
compressed. Each compressed copy is made on first request and then kept in memory, so the main thread holds up to
about one more copy of every compressible file per coding (typically a fraction of the build's size, plus about
1 MB for the documentation bundle). This is part of the "loaded web build" budget in
[Docker: memory](docker.md#memory). A reverse proxy that compresses itself should forward the header untouched or
strip it; it does not need to compress these files again.

## Limits are per process

The rate limit, the failed-authentication throttle and the heavy-call cap all live in the memory of one server
process. In Milestone 1 there is no shared store:

- Running N replicas multiplies every limit by N, because each replica counts on its own.
- A restart resets all counters.

Plan the limits per replica, or put a shared limiter in front of the replicas.

What is counted, per process:

- **Request rate.** `RATE_LIMIT_PER_MIN` requests per minute. With `API_AUTH=token` the quota belongs to the token;
  with `API_AUTH=none` and for the internal calls of the web UI it belongs to the client address. IPv6 clients are
  counted by their /64 prefix. In front of the token check a separate flood guard allows five times the quota per
  client address, so an unauthenticated flood is throttled too.
- **Failed authentication.** 10 failed token checks per minute per client address; after that even the right token
  is refused with 429 until the minute is over.
- **Heavy calls.** `MAX_HEAVY_PER_CLIENT` concurrent heavy calls per caller (token, or client address).

The failed-authentication throttle is keyed by client IP address. If `TRUST_PROXY` is wrong, every request appears
to come from the proxy's address, and one bad client locks out everyone behind it. People who share one address
(an office NAT, a mobile carrier) share one failure budget in the same way.

## API tokens

Tokens are stored as SHA-256 hashes, never in clear. To create a token and its hash:

```sh
TOKEN=$(openssl rand -base64 32)
printf %s "$TOKEN" | shasum -a 256
```

Give the token to the caller and put the 64-character hash into `API_TOKENS` (comma-separate several). On Linux,
`sha256sum` does the same as `shasum -a 256`. Use `printf %s`, not `echo`: a trailing newline would change the hash.

The hash is unsalted, so a weak token can be guessed offline by anyone who sees the configuration. Always generate
tokens with high entropy, as above; never use a memorable word. For example, the token `d0c-example-token` hashes to
`1ed36168586d881b6cb9e5ea89f6458c3b89706ec6cf8511edf5edb83ac03cb9`, and anyone who has this page knows it, so it
must only ever be used to try things out.

## Behind a reverse proxy

TLS, compression and access control belong to the reverse proxy; the server sends no HSTS header on purpose.

Set `TRUST_PROXY` to the number of proxies between the internet and the server (usually `1`). The server then takes
the client address from `X-Forwarded-For`, counting from the right, and takes the host and scheme from
`X-Forwarded-Host` and `X-Forwarded-Proto`. Rate limits, the failed-authentication throttle, `ALLOWED_HOSTS` and the
same-origin check of the web UI's server calls depend on those values.

With `TRUST_PROXY` above 0 the outermost proxy (the one that faces the internet) MUST set or overwrite
`X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` on every request. If it passes a client-supplied value through, the server trusts it, and a
client can pick its own rate-limit bucket, dodge the throttle or fake its origin. With `TRUST_PROXY=0` these headers
are ignored completely.

With more than one proxy in a chain (`TRUST_PROXY=2`), only the outermost one overwrites `X-Forwarded-For`; each
inner proxy appends the address it saw, so the server can count entries from the right. `X-Forwarded-Host` and
`X-Forwarded-Proto` are likewise set by the outermost proxy only, and inner proxies must pass them through
unchanged (the server reads the right-most value of each).

The server logs a warning at start-up when the API is on and `TRUST_PROXY` is 0, because behind a proxy all clients
would then share one bucket.

### nginx, at the root of a host

```nginx
server {
    listen 443 ssl;
    server_name tools.example.com;
    # ssl_certificate and ssl_certificate_key go here.

    client_max_body_size 1m;   # match MAX_BODY_BYTES

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $http_host;
        # Overwrite, never append: $proxy_add_x_forwarded_for would keep what the client sent.
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Start the server with `TRUST_PROXY=1 HOST=127.0.0.1 ALLOWED_HOSTS=tools.example.com`.

### nginx, under a sub-path

Start the server with `BASE_PATH=/tools`. The server answers under `/tools` itself, so the proxy must not strip the
prefix: leave the URI part out of `proxy_pass`.

```nginx
location = /tools {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location /tools/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

The pages, the API and the docs are then at `https://tools.example.com/tools/`,
`https://tools.example.com/tools/api/v1/...` and `https://tools.example.com/tools/api/docs`.

### Caddy, under a sub-path

```caddyfile
tools.example.com {
    # handle keeps the /tools prefix; handle_path would strip it, which BASE_PATH does not expect.
    # Two paths, so /toolsfoo is not matched (a bare /tools* would match it).
    @tools path /tools /tools/*
    handle @tools {
        reverse_proxy 127.0.0.1:8080
    }
}
```

By default Caddy's `reverse_proxy` ignores incoming `X-Forwarded-*` values and sets `X-Forwarded-For`,
`X-Forwarded-Proto` and `X-Forwarded-Host` itself, which is what `TRUST_PROXY=1` needs. Do not add `trusted_proxies`
for clients you do not operate. For the root of the host, use `reverse_proxy 127.0.0.1:8080` without the `handle`
block and without `BASE_PATH`.

### Authentication in front of the web UI

The web UI has no login of its own. To restrict it, put an authenticating proxy in front, for example
[oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) or [Authelia](https://www.authelia.com/). With nginx
and oauth2-proxy (listening on `127.0.0.1:4180`):

```nginx
location /oauth2/ {
    proxy_pass http://127.0.0.1:4180;
    proxy_set_header Host $http_host;
    proxy_set_header X-Auth-Request-Redirect $request_uri;
}

location = /oauth2/auth {
    internal;
    proxy_pass http://127.0.0.1:4180;
    proxy_set_header Host $http_host;
    proxy_set_header Content-Length "";
    proxy_pass_request_body off;
}

location /tools/ {
    auth_request /oauth2/auth;
    error_page 401 =403 /oauth2/sign_in;

    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Authelia works the same way through nginx's `auth_request` (see its nginx integration guide).

Programs calling the API cannot complete a browser login. Either leave `API_ENABLED` off, or add a more specific
`location /tools/api/ { ... }` without `auth_request` so API calls are protected by their bearer tokens
(`API_AUTH=token`) instead. Never combine `API_AUTH=none` with an API path the proxy leaves open.

## DNS rebinding and `ALLOWED_HOSTS`

Server tools accept calls from the web UI without a token, protected by a same-origin check. On an intranet, a web
page under an attacker's domain can be made to resolve to the server's private address ("DNS rebinding"), and its
requests then look same-origin. `ALLOWED_HOSTS` closes this: only the host names you list are served. The server
warns at start-up if `SERVER_TOOLS` is on and `ALLOWED_HOSTS` is empty. Include the port when it is not the default
one for the scheme, for example `tools.example.com,localhost:8080`.

## Health check

`GET /healthz` answers `{"status":"ok"}`. It lives at the root, outside `BASE_PATH`, and is exempt from
`ALLOWED_HOSTS` so a probe can address the server by IP address.

## What the browser can read

The page reads `config.json` at `<BASE_PATH>/config.json`. It contains exactly `basePath`, `serverTools`, `apiEnabled`,
`toolsDisabled`, `customLinks` and `defaultLocale`; tokens, limits and every other setting stay server-side.
