---
paths:
  - "infra/**"
  - "compose.yaml"
  - "compose.prod.yaml"
  - "**/Dockerfile"
  - "**/*.Dockerfile"
  - ".github/workflows/**"
---

# Infrastructure rules

Containers:
- Runtime images are distroless, non-root (UID 65532), with `read_only: true`, `cap_drop: [ALL]`,
  `security_opt: [no-new-privileges:true]`, `tmpfs: [/tmp]`, memory and PID limits.
- No secrets in images, build args or compose files. Production secrets are Docker secrets read
  through `*_FILE` variables.
- Only Caddy publishes ports. Postgres and Valkey stay on the `data` network (`internal: true`).
  Dev-only port publishing binds to `127.0.0.1`.
- Health checks use `node -e "fetch(...)"` against the internal listener (no curl in distroless).
- Base images pinned by digest in `compose.prod.yaml` and Dockerfiles (Renovate updates them).

GitHub Actions:
- Pin every action by full commit SHA with a version comment.
- Top-level `permissions: {}`; grant per job only what it needs.
- Never use `pull_request_target` with checkout of PR code. Never interpolate
  `${{ github.event.* }}` directly into `run:` scripts; pass through `env:`.
- `persist-credentials: false` on `actions/checkout`.
- Workflows must pass `zizmor`.
