# Changesets

Every PR with a user-visible change adds a changeset: run `pnpm changeset`, pick the packages,
choose patch/minor/major, and describe the change for users (not for developers).
All `@vrata/*` packages are versioned together (`fixed`), so the release number is the product
version.
