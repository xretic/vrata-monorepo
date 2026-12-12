# packages/egress 🔴

SSRF-safe outbound HTTP client used by `idp` (upstream IdPs, client `jwks_uri`, HIBP) and
`worker` (webhooks). Implements SEC-NET-01. Task B1.5: B1.5a address policy, B1.5b client,
B1.5c lint rule against outbound HTTP outside this package.

## Layout

```
src/ip.ts       IP literals → bytes (canonical spellings only, no zone IDs)
src/ranges.ts   the block list: data, one row per range with its RFC
src/policy.ts   isPublicAddress, allPublic (DNS answers), precheckUrl (URLs); not exported
src/client.ts   createEgressClient: guarded lookup, redirects, limits, typed results
```

## Behaviour

- Accepts only `https:` URLs; `http:` only for hosts in `allowHttpHosts` (development only).
  URLs with credentials (`user:pass@`) and host names with an empty label (`localhost..`)
  are refused.
- IPv4 tricks (decimal `2130706433`, octal `0177.0.0.1`, hex `0x7f.1`, short `127.1`,
  percent-encoded, full-width digits, trailing dot) need no parser of our own: the WHATWG URL
  parser turns them all into dotted decimal before the policy sees the host. Tests prove it.
- IPv4: refuses every range in `ranges.ts` (private, loopback, link-local and cloud metadata,
  CGNAT, documentation, benchmarking, multicast, reserved) and the Azure WireServer
  `168.63.129.16`, a public address that reaches the platform agent API.
- IPv6 is an allow-list: only global unicast `2000::/3`, minus the rows in `ranges.ts`. So
  `::1`, IPv4-mapped and -compatible forms, unique-local (AWS `fd00:ec2::254`), link-local and
  multicast are refused without a row each. NAT64 `64:ff9b::/96` is judged by the IPv4
  address it carries.
- Localhost names (`localhost`, `*.localhost`) are refused without asking DNS (RFC 6761).
- Resolves DNS itself inside the `lookup` Node connects with (`guardedLookup`): a DNS answer
  is used only if it is not empty and **every** address in it is public, and Node connects
  only to those addresses, so a name cannot rebind between check and connect. IP literals
  are checked by the precheck, because Node does not call `lookup` for them.
- `trustedPrivateHosts` (exact names, development and e2e only, e.g. `auth.localhost` for the
  second realm that stands in for Google) skips the address check for those hosts.
- Redirects (301, 302, 303, 307, 308) are followed for GET only, at most 3, each target
  prechecked again and resolved through the same `lookup`; never from https to http.
  Once a redirect leaves the origin, none of the caller's headers follow (credentials, API
  keys, signatures). POST (webhooks) is never redirected: the 3xx comes back as
  `bad_status`, and only POST may carry a body (enforced by the `EgressRequest` type). The
  body of a 3xx is not read.
- Timeouts: idle 3 s (no bytes for that long, connecting included) and total 10 s for the
  whole request with its redirects. Responses over 1 MiB (declared or streamed) are
  `too_large`. `accept` lists the media types a call site handles. No compression is asked
  for (`Accept-Encoding: identity`) and a response with any other `Content-Encoding` is
  `unexpected_content_type`: the body is never decoded, so it cannot become a decompression
  bomb later. The caller cannot set `Host` or framing headers.
- Returns typed errors (`invalid_url`, `blocked_destination`, `timeout`, `too_large`,
  `too_many_redirects`, `bad_status` with the status, `unexpected_content_type`,
  `network_error`) without URL or upstream text, and never throws for an expected failure.
  The client does not log; callers log the error code and host.

## Rules

- Built on `node:http` and `node:https`: no dependencies. `http.request` documents the
  `lookup` option that the guard relies on, and connects to exactly the addresses it returns.
- Every request uses `agent: false`: the global agent may route through a proxy from the
  environment (`NODE_USE_ENV_PROXY`, `http.setGlobalProxyFromEnv`), and a proxy resolves the
  name itself, around the guard. A test proves the client ignores a process-wide proxy.
- The block list is data in `ranges.ts` with a test row per range; `policy.test.ts` fails if
  a range has no row.
- ESLint (`@vrata/eslint-config`, B1.5c) refuses `fetch`, `node:http(s)` clients, `net`/`tls`
  connections and `undici` everywhere else; only this package sets `allowOutboundHttp`. Test
  files are exempt. It cannot see HTTP clients inside npm packages (e-mail, OIDC client,
  OTLP): those are judged when the dependency is approved.
- Never log full URLs that may contain secrets in query strings; log host and path only.
- `trustedPrivateHosts` and `allowHttpHosts` must stay empty in production:
  `createEgressClient` throws if they are set with `environment: 'production'` (which comes
  from `VRATA_ENV` through `@vrata/config`, never `NODE_ENV`), and keeps frozen copies, so a
  list changed later changes nothing. They never come from tenant or request
  data.
- The policy functions are not exported from the package. `precheckUrl` judges IP literals
  only; a `kind: 'name'` result is safe only after the client has checked its DNS answer, so
  a precheck is never a reason to fetch with another HTTP client.
- Not detectable and therefore not supported: NAT64 network-specific prefixes, 6rd and ISATAP
  in global address space (their embedded IPv4 cannot be found without knowing the prefix).
  An operator-configured extra block-list (and `nat64Prefixes`) is a follow-up.
- Open for a maintainer (B1.5b security review): the system resolver (`getaddrinfo`) runs on the
  libuv thread pool that argon2 also uses, and a name whose DNS never answers holds a thread
  for the resolver's own timeout even after the client returned `timeout`. Options: a cap on
  concurrent lookups, or a c-ares `Resolver` with short timeouts for untrusted names. Also
  open: ports allowed per call site (today any port on a public address).
