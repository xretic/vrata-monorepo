# ADR-0025: Keep pictures in an object storage, a local folder or S3

- **Status:** Proposed
- **Date:** 2027-01-02
- **Deciders:** maintainers

## Context

People, organizations and applications get pictures. Somebody uploads them, and browsers of strangers load them, so
they are the first files of others that Vrata keeps and hands out. A single server should need nothing new for it; an
installation with several servers has no common disk.

## Decision

**1. One interface, two stores** (`packages/storage`), chosen with `VRATA_STORAGE`:

| Value | Where | For |
|---|---|---|
| `local` (default) | the folder `VRATA_STORAGE_DIR`, a volume that idp and admin-api share | development, one server |
| `s3` | a private bucket of Amazon S3, or a server with the same protocol over `https` | several servers |

**2. Our own signature for S3**, about 70 lines, checked against the example that AWS publishes. The AWS SDK has an
HTTP client of its own that would go around the egress guard (SEC-NET-01), and brings dozens of packages. We need three
calls: put, get, delete.

**3. The database has the name, the store has the file.** A name is 256 random bits and the real type
(`<43 characters>.webp`). A new picture gets a new name. The file is written before the name and the old file deleted
after it, so a name always has a file; what can stay behind after a failure is a file without a name, and the log
says so.

**4. What is taken** (SEC-FILE-01): PNG, JPEG and WebP by their first bytes, at most 45 000 bytes and 1024 pixels a side.
No SVG, which can carry scripts. The console cuts a square of 256 pixels and draws it again, which also drops what a
photo says about itself. In base64 such a file fits into the 64 KiB that our services accept, so no limit had to grow.

**5. Who shows them.** The idp, for the users of a site, at `/realms/{realm}/avatars/{name}` and in the claim `picture`
(scope `profile`). The console shows every picture from its own address, through admin-api, because its CSP allows no
other. Pictures of the people of the console, of organizations and of applications are not public. The
idp asks the database for the name first, so made-up names cost no request to the storage.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| A folder or S3 behind one interface (chosen) | Nothing new to run on one server; the cloud when it is needed | Two implementations; one test suite runs against both |
| Pictures in PostgreSQL | One backup, one transaction | The database grows with files and serves them |
| S3 only, MinIO for small installations | One implementation | One more server to run and update for a few pictures |
| The AWS SDK | Complete | Goes around the egress guard; many packages |
| Links signed by S3 for browsers | No traffic through us | The CSP of the console would have to allow another origin; links expire |
| Gravatar or a link to somewhere else | No storage | Tells others who uses a site |

## Consequences

- admin-api writes to the store and the idp only reads; the volume is mounted read-only there.
- With `s3` admin-api needs a way out to the internet, which it had not before. `compose.s3.yaml` adds it, so that
  installations with a folder do not get it.
- In production the egress guard reaches public addresses only, so a MinIO in the internal network does not work with
  `s3`. Access keys only: roles of AWS machines (IMDS) are not supported yet.
- A picture stays readable for whoever knows its address, and for up to a day in caches after it was removed.
- A backup of the database without the folder leaves names without files: initials show instead. The folder belongs in the
  backup.
- A site cannot upload a picture for its user yet; an administrator does. That needs a call with the user's token.
- Deleting an account (B2.8) has to delete the file too.
- Changes SEC-API-02 (one address of an organization is for browsers) and SEC-WEB-03 (pictures may be cached).
- Revisit when somebody needs larger files or other kinds.
