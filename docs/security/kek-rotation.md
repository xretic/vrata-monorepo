# Runbook: change the KEK

The KEK encrypts everything Vrata must be able to read again: signing keys, client secrets, TOTP seeds,
and stored sessions and tokens ([format](cryptography.md#envelope-encryption-format)). Change it once a
year, and at once when somebody may have read the file.

Users notice nothing: services keep running, sessions stay valid. **The order matters**: a service that
has not been restarted cannot read what is encrypted with the new key.

## Steps

Paths and commands are for a single host with `compose.prod.yaml`, in a shell prepared as
[deployment.md](../architecture/deployment.md#commands) says.

1. **Add the new key as the first line** of `/etc/vrata/secrets/kek` and keep the old line below it. Make
   the key with `openssl rand -base64 32`, on the server, without printing it into a log or a chat. Owner
   and mode of the file stay as they are ([secrets.md](secrets.md)).
2. **Restart the services that read it.** From now on everything new is encrypted with the new key.

   ```bash
   docker compose restart idp admin-api
   ```

   With several replicas, wait until every one has restarted.
3. **See what is left.** This changes nothing. It must list the new key as "Newest KEK".

   ```bash
   docker compose run --rm rewrap
   ```

4. **Encrypt the rest again.** The job can be stopped and repeated at any time.

   ```bash
   docker compose run --rm rewrap dist/rewrap.js --apply
   ```

   It exits with 0 and says that the older lines can go, or tells what is in the way.
5. **Remove the old line** and restart `idp` and `admin-api` once more. Run step 3 again: exit code 0.
6. **Keep the old key offline**, apart from the backups, as long as you keep a database backup from before
   today. Without it nobody can read the secrets in that backup.

In development: `pnpm db:rewrap` and `pnpm db:rewrap --apply`.

## If the old KEK was stolen

Encrypting again protects what is written from now on. It does not help for what the thief could already
decrypt, which is everything in a database copy they have. So also:

- revoke the signing keys of every realm ([runbook](signing-key-compromise.md)), after step 2;
- give every confidential client a new secret (`POST …/clients/{clientId}/secret`);
- plan a new enrolment of the second factors: a TOTP seed cannot be changed without the user;
- end all sessions if the thief had a recent copy of the database.

## If values are not readable

- `NOT IN THE KEK FILE`: a line was removed too early. Put it back and start again at step 2. If the key
  is lost, so are the values: clients need new secrets, users a new second factor, and
  `vrata keys revoke --all` makes the idp create new signing keys.
- `not readable` although the key is there: the value does not belong to its row. Somebody changed the
  database by hand, or worse. Treat it as an incident.
