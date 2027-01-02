# packages/storage 🔴

Pictures of people, organizations and applications: a local folder or S3 (ADR-0025). Used by `admin-api`, which
writes, and `idp`, which only reads.

## Layout

- `src/store.ts`: `ObjectStore` (`put`, `get`, `delete`, `close`) and `keySegments`, the only form of a key that either
  store accepts (SEC-FILE-02). `StorageError` names the store and a code, never a path, URL or credential.
- `src/local.ts`: a folder. Writes to a temporary file and renames it.
- `src/s3.ts`, `src/signature.ts`: S3 through the egress guard, with our own Signature Version 4 (no query strings).
- `src/picture.ts`: `readPicture(bytes)`, what a file really is (SEC-FILE-01), and the limits.
- `src/avatars.ts`: `createAvatars(store)` → `save`, `read`, `remove`. Makes the names.
- `src/create.ts`: `createObjectStore(config.storage, vrataEnv)`.

## Rules

- No key and no name from a request reaches a store without `isAvatarName`.
- `stores.test.ts` runs the same tests against both stores. A new method needs them too.
- The limit of 45 000 bytes fits into the 64 KiB that the services take as a body. Raising it means raising that.
- No SDK: it would go around the egress guard.
