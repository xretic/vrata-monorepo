# Runbook: a signing key may have been stolen

Threat A21 in the [threat model](threat-model.md). Whoever has a private signing key of a realm can
write tokens for any user of it, and every application of the realm accepts them. Do not wait for
certainty: revoking a key that was not stolen costs little.

Commands below are for a single host. In development use `pnpm vrata keys …` instead of
`docker compose … dist/cli/main.js keys …`.

## 1. Was the KEK exposed too?

Private keys are stored encrypted with the KEK. Somebody who has the KEK **and** can read the database
also reads the keys created after the revocation. If that is possible, first put a new KEK in front:
add a line to the file `kek` (newest first, see [cryptography.md](cryptography.md)), keep the old line,
and restart `idp` and `admin-api`. New signing keys are then encrypted with the new KEK.

There is no job yet that encrypts the other secrets again. TOTP seeds and client secrets stay readable
with the old KEK: rotate the client secrets, and plan a new enrolment of the second factors.

## 2. Revoke

```bash
docker compose -f compose.prod.yaml run --rm --no-deps admin-api \
  dist/cli/main.js keys revoke --realm <realm> --all
```

- `--all` is right when you do not know exactly what was read: the `next` key lies in the same table.
- `--kid <key id>` revokes one key; `keys list --realm <realm>` shows the IDs.
- Repeat it for every realm the thief could read. The keys of `system` sign the tokens of
  administrators, so do that realm first.

`idp` and `admin-api` keep keys in memory for up to a minute. Restart both to end that at once:

```bash
docker compose -f compose.prod.yaml restart idp admin-api
```

## 3. Check

`https://<auth host>/realms/<realm>/protocol/openid-connect/certs` must list new key IDs and none of
the revoked ones. If the old ones are still there after a minute, the `idp` could not load the realm
and keeps serving the last version it had: look at its log, then restart it.

## 4. What stops working

- Every ID token and JWT access token signed with the key. Access tokens live for minutes; the
  applications get new ones with their refresh tokens.
- Users stay signed in: sessions and refresh tokens are random values in the database and do not
  depend on the key. If the thief could **write** to the database or run code in `idp`, that is another
  incident: also end the sessions of the users concerned (console, or
  `POST /v1/realms/{realm}/users/{id}/revoke-sessions`).

## 5. Tell the applications

An application may keep the old public key until it loads the key set again; most libraries do that
when they meet an unknown key ID, some only after hours. Ask the owners to restart their application
or clear its cache, and to end sessions that began since the theft: Vrata cannot see a token that was
forged elsewhere.

## 6. Look for abuse

- The audit log of the realm has `signing_key.revoked` with the key IDs and the time.
- For `system`: read everything administrators did since the earliest possible theft. A forged token
  carries the ID of a real administrator, so ask them.
- Continue with the incident steps in [SECURITY.md](../../SECURITY.md#incident-response).
