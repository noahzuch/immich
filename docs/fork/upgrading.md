# Upgrading to a new upstream release

This is the procedure for moving the fork's patch stack onto a newer upstream release tag. A human
can follow it directly; Claude Code follows it through the `fork-upgrade` skill, stopping after
each step to report and wait for the user.

Placeholders: `<base>` = current upstream base tag, `<target>` = chosen upstream release tag,
`<old-main>` = the commit `main` points to before the upgrade.

Rules for the whole procedure:

- `main` stays untouched until step 7. All work happens on `upgrade/<target>`.
- Generated files are never hand-merged; they are regenerated per commit.
- The draft PR of step 6 is never merged.

## 1. Preflight

```bash
git status --porcelain                       # must be empty
git switch main
git fetch origin
test "$(git rev-parse main)" = "$(git rev-parse origin/main)" && echo "main == origin/main"
BASE="v$(jq -r .version package.json)"        # the fork never bumps versions
git merge-base --is-ancestor "$BASE" main && echo "based on $BASE"
OLD_MAIN=$(git rev-parse main)
gh pr list -R noahzuch/immich --state open --base main
```

- Stop if the tree is dirty, `main` differs from `origin/main`, or `main` is not based on `<base>`
  (if the tag is missing locally, run `git fetch upstream --tags` first).
- Note `<old-main>` and the open feature PRs; they need rebasing after the swap (step 7).

## 2. Fetch and choose the target

```bash
git fetch upstream --tags
git tag -l 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | awk -v b="$BASE" 'f; $0 == b { f = 1 }'
```

- List the stable releases newer than `<base>` and suggest the newest. The user picks the target;
  never choose it silently.
- **Refuse** any target that is equal to or older than `<base>` (upstream does not support
  downgrades), and any pre-release.
- Present the release notes of **each release** between `<base>` (exclusive) and `<target>`
  (inclusive), in order, one section per release:
  `gh release view <tag> -R immich-app/immich --json body -q .body`.
- Warn explicitly about breaking changes, new database migrations, and a major-version jump (the
  official mobile app only matches its own server major version).
- From here on nothing contacts upstream; the tags are local.

## 3. Rebase on a separate branch

```bash
git switch -c upgrade/<target> main
```

`main` stays untouched. The rebase itself runs in step 4.

## 4. Rebase with per-commit regeneration of generated files

Prerequisites: the target's toolchain and dependencies, and the dev Postgres on `localhost:5432`
with the target's image and schema. No fork commit touches dependencies, tooling or the dev
database setup, so prepare everything from the target tag before the rebase:

```bash
git switch --detach <target>
mise install && mise x -- pnpm i --frozen-lockfile
git checkout -- mise.dev.lock                  # only if mise rewrote it: upstream's lock wins
docker compose -f docker/docker-compose.dev.yml up -d database
mise //server:build && mise //server:migrations run   # target schema, needed by `mise //:sql`
git switch upgrade/<target>
```

- If the target moves the dev database to a new Postgres major version, the image's in-place
  upgrade can fail on Docker Desktop bind mounts (`Invalid cross-device link`). The dev data is
  disposable: stop the container, move `docker/library/postgres` aside as a backup, start the
  database on an empty directory and run the migrations.
- `mise //:sql` against a database without the target's schema does not fail; it silently drops
  queries from `server/src/queries/*.sql`. Errors such as `no result` or foreign key violations in
  its log are normal (dummy parameters); `relation "…" does not exist` means migrations are
  missing.
- `mise.dev.lock` belongs to upstream. If a mise run rewrites it (re-resolved conda builds),
  discard the change; keeping it would add a fork diff to an upstream file on every upgrade. The
  exec step refuses to run on a dirty tree anyway.
- If `e2e/test-assets` shows as modified, run `git submodule update e2e/test-assets`.

```bash
git rebase --onto <target> <base> upgrade/<target> \
  --exec 'if [ -e mise-tasks/fork/regen-if-needed ]; then mise //:fork:regen-if-needed; fi'
```

- `mise //:fork:regen-if-needed` runs after every replayed commit. The guard skips it while the
  task does not exist yet: it is added by `chore(fork): tooling & docs`, so it is missing after
  the first replayed commit (`chore(fork): CI adjustments`). From then on a failing task still
  stops the rebase. If the commit touches
  `server/src/{controllers,dtos,repositories,schema}/`, `open-api/` or `server/src/queries/`, it
  runs `mise //server:build`, `mise //:open-api` and `mise //:sql` and amends the result into that
  same commit. Otherwise it exits immediately.
- On a conflict in a generated file (`open-api/immich-openapi-specs.json`,
  `packages/sdk/src/fetch-client.ts`, `server/src/queries/*.sql`), take the current base's
  version (during a rebase that is "ours") and let the exec step regenerate it:

  ```bash
  git checkout --ours -- <generated-file> && git add <generated-file>
  ```

- Resolve conflicts in source files by hand, `git add` them, then `git rebase --continue`; the
  exec step still runs for that commit. Start from the target's version of the file and re-apply
  only what the fork commit added (`git diff <commit>~1 <commit> -- <file>` shows it). Watch for
  duplicates when upstream added the same thing (e.g. a mock handler).
- A clean auto-merge is no proof: before continuing, review the fork's changes in files upstream
  also changed (`git diff <target> -- <file>`), together with the feature-specific comparisons of
  step 5.
- If the exec step fails (e.g. Postgres not reachable), fix the cause, run
  `mise //:fork:regen-if-needed` manually, then `git rebase --continue`.
- Afterwards check the stack: `git log --reverse --format=%s <target>..HEAD` starts with
  `chore(fork): CI adjustments` and `chore(fork): tooling & docs`, followed by the feature commits.
  The generated files must differ from `<target>` only by fork additions:
  `git diff --stat <target> HEAD -- open-api packages/sdk/src/fetch-client.ts server/src/queries`.

### A newer release appears during the upgrade

If the user picks a newer release `<new>` before the swap, do not start over. Present its release
notes (step 2), prepare its dependencies and database (prerequisites above), then move the
resolved stack across; earlier conflict resolutions carry over:

```bash
git switch -c upgrade/<new> upgrade/<target>
git rebase --onto <new> <target> upgrade/<new> \
  --exec 'if [ -e mise-tasks/fork/regen-if-needed ]; then mise //:fork:regen-if-needed; fi'
```

Keep `upgrade/<target>` until `upgrade/<new>` has passed step 5, then delete it. From then on
`<new>` is the target.

## 5. Local checks

```bash
mise //server:checklist
mise //web:checklist
mise //web:check
```

Stop on failures and fix them in the commit that introduced the problem (fixup + rebase on the
upgrade branch), not in a new trailing commit.

Feature-specific comparisons:

- **All photos selection bar:** compare `web/src/routes/(user)/photos/[[assetId=id]]/+page.svelte` with `web/src/routes/(user)/all-photos/[[photos=photos]]/[[assetId=id]]/+page.svelte` and port new Photos actions.
- **Album picker scope:** `web/src/routes/(user)/albums/[albumId=id]/[[photos=photos]]/[[assetId=id]]/+page.svelte` adds `withSharedAlbums: true` to the "Add photos" timeline options (marked `fork(album-picker-shared)`); re-apply on conflicts.
- **Owner badge pill:** `web/src/lib/components/assets/thumbnail/Thumbnail.svelte` carries a fork edit in the owner-badge block (pill + `mdiAccount` icon, marked `fork(all-photos)`); on conflicts keep upstream's logic and re-apply the pill markup.
- **All photos album visibility:** compare `visibleAlbumIds` in `server/src/repositories/asset.repository.ts` with `inSharedAlbum` in `server/src/utils/database.ts` (same access rule) and follow upstream changes.

## 6. CI via draft PR onto the target

Pushing a branch triggers no CI, and a PR against `main` runs none either: the upgrade branch
rewrites history, so GitHub cannot build the PR's test merge commit and starts no `pull_request`
workflow. The draft PR therefore targets a temporary branch at the target commit. That way every
upstream `pull_request` workflow runs, including ones upstream adds later, without workflow edits.

```bash
git push origin "<target>^{commit}:refs/heads/upgrade-base/<target>"   # a branch, never the tag
git push -u origin upgrade/<target>
gh pr create -R noahzuch/immich --draft --base upgrade-base/<target> --head upgrade/<target> \
  --title "chore(fork): upgrade to <target> [do not merge]" \
  --body "Runs CI for the upgrade to <target>. Never merge; main is replaced by a force push."
gh pr checks <pr-number> -R noahzuch/immich --watch   # once checks are listed; too early it exits
```

- **Never merge this PR**: a squash merge would destroy the patch stack.
- The `main` ruleset does not apply to this PR, so GitHub marks no check as required. Use the
  required checks of that ruleset as the checklist; each must be green or skipped by path filters.
- Path filters compare against the target: only jobs for areas the fork changes run, on the full
  code; everything else is identical to the target, which upstream tested. `test.yml` and
  `docker.yml` always run in full because `chore(fork): CI adjustments` edits them.
- `check-openapi` compares against the spec on `main`, so upstream's breaking changes between
  `<base>` and `<target>` turn it red; that is expected. Fork API changes must be additive; check
  them locally against the target, which must report no breaking changes:

  ```bash
  git show <target>:open-api/immich-openapi-specs.json > /tmp/base.json
  docker run --rm -v /tmp/base.json:/base.json:ro -v "$PWD/open-api:/rev:ro" tufin/oasdiff \
    breaking /base.json /rev/immich-openapi-specs.json --fail-on ERR
  ```

- CodeQL only runs on PRs into `main` or `release/*`; it runs on the push to `main` in step 7.

## 7. Swap

Only after CI is green and the user approves the swap:

```bash
gh pr close <pr-number> -R noahzuch/immich --comment "Swapped into main by force push."   # close FIRST
git push --force-with-lease=main:"$OLD_MAIN" origin upgrade/<target>:main                  # admin bypass
git switch main && git reset --hard origin/main
git branch -D upgrade/<target> && git push origin --delete upgrade/<target> upgrade-base/<target>
```

- Close the draft PR **before** the push, so it never shows up as merged.
- After the push, check that CodeQL passes on `main`; it does not run on the draft PR.
- Rebase each open feature branch onto the new `main`, then update its PR:

  ```bash
  git rebase --onto main "$OLD_MAIN" feat/<topic>
  git push --force-with-lease origin feat/<topic>
  ```

## 8. Release

Run `mise //:fork:release` (see [releasing.md](releasing.md)) to publish `<target>-custom.1`, then
deploy with a database dump first.
