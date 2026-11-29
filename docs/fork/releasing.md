# Releasing and deploying

## Release: `mise //:fork:release`

The task `mise-tasks/fork/release` turns the current `main` into a fork release:

1. **Guards** (each failure is reported by name, nothing is tagged): `clean-tree`, `on-main`,
   `main-equals-origin` (after `git fetch origin`), `ci-green` (all push runs on `main` for HEAD
   completed successfully, including Test), `upstream-base` (`v<package.json version>` is a stable
   tag that exists locally and is an ancestor of HEAD; otherwise run `git fetch upstream --tags`).
2. **Tag:** computes the next free `<upstream-base>-custom.<n>` (`n` starts at 1 per base), shows
   the commits since the last fork release and asks once for confirmation.
3. **Publish:** `git tag`, `git push origin <tag>` (that tag only, never `--tags`), then
   `gh release create <tag> --notes-file <generated notes>`.
4. **Verify:** watches the Docker workflow run of the release (`gh run watch`) and checks that
   `ghcr.io/noahzuch/immich-server:<tag>` exists.
5. **Deploy instructions:** printed with the real values filled in. The task never touches the server.

`mise //:fork:release --dry-run` runs the guards, computes the tag and writes the release notes to
a temporary file (path printed), without tagging, pushing or creating a release.

Release notes contain a header (base, server image, matching upstream ML image
`ghcr.io/immich-app/immich-machine-learning:<upstream-base>`, links to skipped upstream releases),
a "Fork features" list (commit subjects since the base, without `chore(fork):` commits) and
upstream's notes of the base release with all `@mentions` neutralised.

Before releasing, smoke-test the state of `main` in `mise dev`.

## Server setup (one time)

The server keeps upstream's `docker-compose.yml` unmodified. Next to it, on the server only:

`docker-compose.override.yml`:

```yaml
services:
  immich-server:
    image: ghcr.io/noahzuch/immich-server:${IMMICH_FORK_VERSION:?set IMMICH_FORK_VERSION in .env}
```

`.env` (add the second line; upstream's ML image keeps using `IMMICH_VERSION`):

```bash
IMMICH_VERSION=<upstream-base>
IMMICH_FORK_VERSION=<fork-tag>
```

Real values never go into this repository. If the ghcr.io package is private, run
`docker login ghcr.io` on the server or make the package public.

## Backup before each deployment

Upstream's [backup and restore guide](../docs/administration/backup-and-restore.md) is the
reference; this is the fork checklist on top of it.

1. Create an on-demand database dump: Administration > Job Queues > Create job >
   **Create Database Dump**, or via CLI with `pg_dump`:
   `docker exec -t immich_postgres pg_dump --clean --if-exists --dbname=<DB_DATABASE_NAME> --username=<DB_USERNAME> | gzip > "<backup-dir>/dump.sql.gz"`.
2. Verify the dump exists and its file name shows the **old** Immich version.
3. Note the current `IMMICH_FORK_VERSION` and `IMMICH_VERSION` values; they are the rollback target.

No per-deployment file backup is needed (migrations do not touch files); the regular 3-2-1
backups of `UPLOAD_LOCATION` are assumed.

## Deploy

1. Set `IMMICH_FORK_VERSION=<fork-tag>` and `IMMICH_VERSION=<upstream-base>` in `.env`.
2. `docker compose pull && docker compose up -d`
3. Smoke-test right away: the version in the UI, the fork features, basic browsing and an upload.

## Rollback

An older server refuses to start on a database migrated by a newer one, so a rollback needs a
database restore via the CLI (the UI restore is not available then).

1. Put the noted old values back into `.env` (`IMMICH_FORK_VERSION=<previous-fork-tag>`,
   `IMMICH_VERSION=<previous-upstream-base>`).
2. Restore the dump from before the deployment with `psql`, following upstream's
   [restore via command line](../docs/administration/backup-and-restore.md#restore-cli):
   recreate the containers without starting them, start `immich_postgres`, pipe the dump into
   `docker exec -i immich_postgres psql --dbname=<DB_DATABASE_NAME> --username=<DB_USERNAME> --single-transaction --set ON_ERROR_STOP=on`.
3. `docker compose up -d` and verify immediately.

Caveat: anything uploaded after the dump exists as files on disk but is missing from the restored
database. Smoke-test right after deploying to keep that window small.

## Exit: back to upstream

While the fork has no custom database changes, switching to upstream's server image of the same
base needs no restore: remove `docker-compose.override.yml` (or point it at
`ghcr.io/immich-app/immich-server:${IMMICH_VERSION}`) and run
`docker compose pull && docker compose up -d`. Moving to a newer upstream version afterwards is a
normal upstream upgrade.
