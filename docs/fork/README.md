# noahzuch/immich fork

`noahzuch/immich` is a public, long-lived fork of [immich-app/immich](https://github.com/immich-app/immich).
It adds custom server and web features for a private photo server. The official mobile app and
upstream's machine-learning image are used unchanged.

- `main` is an upstream **release tag** plus a small rebased patch stack:
  `chore(fork): CI adjustments` → `chore(fork): tooling & docs` → one squash commit per feature.
- Upgrades rebase the stack onto a newer upstream release tag. Upstream `main` is never merged.
- Releases are tagged `<upstream-base>-custom.<n>` and publish
  `ghcr.io/noahzuch/immich-server:<tag>`. `package.json` versions stay upstream's.
- immich is AGPLv3; this public repository provides the source of the deployed build.

## Features

Each user-visible feature adds a line here when it is merged (name, short description,
fork-only or possibly upstreamable).

- **All photos** (`/all-photos`, entry on Explore) — timeline of own, partner and shared-album assets with album filter, album labels and owner names. Fork-only page; server album filter possibly upstreamable (without `withSharedAlbums`).
- **Album picker includes shared albums** — "Add photos" on an album page also offers photos from albums shared with you (one-line change in the upstream album page, uses the All photos `withSharedAlbums` timeline parameter). Fork-only.
- **Thumbnail SSD cache** (fork-only): keeps a copy of every grid thumbnail (not the previews of
  the detail page) on a fast folder (e.g. an SSD) and serves the grid from it. Thumbnails are
  copied when first viewed and after they are (re)generated; a sync job fills the rest at startup
  and nightly and prunes outdated files.

  Deployment: mount an SSD folder into the `immich-server` container (e.g.
  `- /mnt/ssd/immich-thumb-cache:/thumb-cache`) outside the media location and set
  `IMMICH_THUMBNAIL_CACHE_LOCATION=/thumb-cache`. Optional `IMMICH_THUMBNAIL_CACHE_MIN_FREE` (GB of
  free space to keep, default 5). The cache is rebuildable and not part of backups.

  The folder must already exist (the server never creates it; the Docker mount provides it) and
  must not be inside the media location, otherwise the cache stays disabled and an error is logged.
  Leave `IMMICH_THUMBNAIL_CACHE_LOCATION` unset to disable the cache; do not set it to an empty
  value, the server refuses to start. The sync job removes outdated cache copies once they are
  older than 1 hour.

## Rules (summary)

- Never use GitHub "Sync fork" / `gh repo sync`, `git push --tags` or `git push --force` without lease.
- No database schema changes or migrations without a new decision (ask first).
- API changes are additive only, so the official mobile app keeps working.
- New UI strings go into `i18n/en.json` and `i18n/de.json` in the same commit.
- Never hand-edit generated files; regenerate them with `mise //:open-api` / `mise //:sql`.
- No secrets, credentials or server configuration in the repository.
- Every change lands through a PR against `noahzuch/immich` `main` with a conventional-commit title
  and is squash-merged. Fork infrastructure uses `chore(fork): …`.
- PRs to immich-app/immich only via the contribute-back flow: branch `contrib/<topic>` from
  `upstream/main`, cherry-pick the feature commit only (never `chore(fork):` commits), regenerate,
  and open the PR after explicit approval.

Agent-specific rules are in [`/CLAUDE.md`](../../CLAUDE.md) and `.claude/`.

## Docs

- [development.md](development.md) — per-clone setup, daily workflow, Definition of Done, GitHub repository settings
- [upgrading.md](upgrading.md) — upgrading to a new upstream release
- [releasing.md](releasing.md) — releasing, deploying, backup, rollback
- [Design and decision journal](../nessy/specs/2026-11-29_fork-setup/spec.md) of this setup
