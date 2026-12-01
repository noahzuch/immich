# Fork setup: release, CI, upgrade, and AI-pairing for the noahzuch/immich fork

> **Decision Journal:** Rationale, rejected alternatives, and implicit knowledge
> are documented in `decisions.md` (same directory).
> On ambiguity: **check there FIRST** before choosing your own interpretation.

## Goal

Turn the public GitHub fork `noahzuch/immich` into a maintainable long-lived downstream of
immich-app/immich. It carries a small, rebased stack of custom server and web features on top of
upstream release tags. It reuses upstream's CI with minimal changes and publishes its own server
image to ghcr.io. Upgrading to new upstream releases follows a documented procedure. The repo ships
a ready setup (CLAUDE.md, guardrails, docs) so the user and Claude can start developing features
together right away.

## Context

- The fork exists to add custom features to a private photo server (F-2, F-46). First candidates
  are timeline extensions: "include shared" album assets; an album filter including "not in any
  album" with album badges; and, as a stretch goal, re-picking a live-photo still frame.
- The repo is a real GitHub fork and is **public**, which the user accepts (F-11, D-3).
  immich is AGPLv3, and the public repo satisfies AGPLv3's source-availability requirement (F-45).
- Upstream releases about weekly. Tags are cut on `release/vX.Y` branches and are not on upstream
  `main` (F-29). `main` currently equals upstream `main` HEAD and has no custom commits (F-10),
  so it is not yet based on a release.
- Upstream changes workflows ~4–5×/week (F-28). Its workflows run in forks thanks to a token
  fallback (F-26). Only a few jobs need upstream's self-hosted runners (F-30).
- Production migrations run in kysely ordered mode, so custom migrations would conflict with
  later upstream migrations (F-22..F-25).
- Upstream ships `AGENTS.md` files. Claude Code reads them only when no `CLAUDE.md` exists, and some
  of their rules conflict with the fork (F-39, F-40, F-42).
- Upstream does not support downgrades. The mobile app is typically compatible with the current
  and prior major version, while the server only matches its own major (F-44, F-53).
- Developer machine: M3 Max with 64 GB RAM. Docker gets only ~8 GB, and nvm's Node shadows mise's
  pinned Node (F-38).
- The user deploys with Docker Compose on their own server (D-15).
- Scope of customisation: server and web only. The official mobile app and upstream's ML image
  are used unchanged (D-2). This rests on two open assumptions: Q-1 (custom server changes keep
  the mobile app working) and Q-2 (upstream's ML image of the base version works with the custom
  server).

## Design

### 1. Branch & upgrade model (D-1, D-18, D-26, D-28)

```
immich-app/immich (upstream)                 noahzuch/immich (public fork)
  release/v3.4 ── v3.4.2 ─┐                    main (default, protected, admin bypass)
  release/v3.5 ── v3.5.0 ─┤ git fetch            <upstream release tag>            ← base
                          │ upstream --tags      ├─ [1] chore(fork): CI adjustments
                          │ (push DISABLED)      ├─ [2] chore(fork): tooling & docs
                          │                      ├─ feat(<feature>): …   ← one squash commit per feature,
                          │                      └─ feat(<feature>): …     may span server+web+generated
                          │                            ▲ squash merge (CI green + review)
                          │                      feat/<topic> ●──●──●  (feature branch, WIP commits)
                          │
                          │                      tag <base>-custom.<n> + GitHub Release
                          │                            ▼
                          │                      upstream docker.yml ─▶ ghcr.io/noahzuch/immich-server:<tag>
   ML image <base> ───────┴──────────────────────────────▶ server: docker compose (+ override.yml, .env)
```

- `main` is the default branch. It holds an upstream **release tag** plus the patch stack:
  `[1] chore(fork): CI adjustments` → `[2] chore(fork): tooling & docs` → one commit per feature. A feature
  commit may span server, web and generated files. Its conventional-commit scope names the
  feature (D-18).
- Infra commits use conventional titles, so they pass the required PR-title check (D-35, D-38).
  Later changes to fork tooling, CI adjustments or docs land as further `chore(fork): …` commits
  in the stack. Squash merges append ` (#N)` to subjects.
- A local `upstream` remote points to `https://github.com/immich-app/immich.git` with its push URL
  set to `DISABLED`. Upstream tags land in the shared local tag namespace (F-52). **Never
  `git push --tags`.**
- Only release tags are adopted, never upstream `main` (F-14, F-15). The GitHub "Sync fork"
  button is never used (F-17).
- `git rerere` stays off until manual conflict resolution becomes burdensome (D-26).
- The release tags are the recovery points. No extra pre-upgrade tags (D-28, F-53).
- The GitHub fork relationship ("forked from", upstream PRs) is unaffected (F-16).
- **Contributing back** (optional, D-4→D-26, D-16):
  1. Branch `contrib/<topic>` from `upstream/main`.
  2. Cherry-pick the feature commit **only**. The infra commits [1] and [2] (which hold CLAUDE.md,
     `.claude/` and `docs/fork/`) are never included.
  3. Regenerate generated files, then open a PR to immich-app/immich after the user explicitly
     approves.

### 2. Feature implementation style (D-5, D-13)

- **Fork-only** features (e.g. "include shared", which is frozen upstream, F-48) are isolated:
  new route pages reuse upstream components such as `<Timeline>` (F-47), new endpoints go in new
  files, and wiring edits to upstream files stay minimal.
- **Possibly-upstreamable** features (e.g. the album filter) are built the upstream way inside
  upstream code, following AGENTS.md, so the commit can be cherry-picked onto `upstream/main` for a
  PR to immich.
- The style is chosen explicitly in each feature's own brainstorm/spec.
- **No custom DB schema changes or migrations** for now (D-5). The first feature that needs one
  triggers a new decision; the recommended path is the `allowUnorderedMigrations: true` patch plus
  additive-only migrations.
- API changes are additive only (D-38).
- New UI strings go into `i18n/en.json` **and** `i18n/de.json` (D-7).

### 3. CI (D-6, D-8, D-37, D-38)

- **Keep (enabled):** Test, Check OpenAPI, Docker, Migration Order, CodeQL, Zizmor,
  PR Conventional Commit, Cache Cleanup.
- **Disable via repo settings** (`gh workflow disable`): Build Mobile, Static Code Analysis,
  Update F-Droid Repo, Prepare new release, Draft new release, Merge translations, CLI Build,
  Update Immich SDK, Docs build, Docs deploy, Docs destroy, Weblate checks, Auto-close PRs (its
  `close_llm` job would close Claude-assisted PRs), Close likely duplicates, Pull Request Labeler,
  PR Label Validation, Preview label, Fix formatting, Backport.
- **Commit [1] "chore(fork): CI adjustments"** keeps edits small. The runner regions it touches changed
  only 0–1×/year (F-30, F-35); churn for the `mirror` and Dockerfile lines was not measured:
  - `test.yml` `web-lint` moves from `runs-on: mich` to a GitHub-hosted runner.
  - The `e2e-tests-ml` GPU job is disabled with `if: ${{ false }}`, not removed, because
    `success-check-e2e` needs it (F-56, D-33).
  - `docker.yml` disables the ML image build job and the ML retag job (`retag_ml`, which would try
    to re-tag non-existent fork ML images) with job-level `if: ${{ false }}`, leaving the
    `pokedex-large` matrix lines untouched, and skips the Docker Hub `mirror` job the same way
    (F-32, D-33, D-40).
  - In `server/Dockerfile`, the hard-coded `IMMICH_REPOSITORY`/`*_URL` values point to the fork
    (F-36, D-9).
- **New workflow `fork-upstream-check.yml`** (D-20, D-33, D-36):
  - It runs weekly and on manual dispatch, and is the 9th active workflow.
  - It opens an issue when a newer stable upstream release than the current base exists, without
    duplicating an open issue for the same release.
- **No workflow drift check** (D-37). New upstream workflows or self-hosted jobs arriving with a
  rebase surface in the upgrade draft PR's CI (D-27).
- **Ruleset on `main`**, modelled on upstream's public rules (F-56, D-38):
  - A pull request is required, with 0 approvals (single developer). Linear history is required.
  - **No force-push block.** Repository admin is a bypass actor, so the upgrade swap push works
    (D-14, D-27).
  - Required check contexts (exact strings), i.e. upstream's list minus checks of disabled
    workflows: `Test & Lint Server`, `Medium Tests (Server)`, `SQL Schema Checks`, `Test Web`,
    `Lint Web`, `OpenAPI Clients`, `Unit Test CLI`, `Unit Test CLI (Windows)`, `Unit Test ML`,
    `Unit Test Mobile`, `ShellCheck`, `End-to-End Lint`, `End-to-End Tests Success`,
    `Docker Build & Push Server Success`, `Docker Build & Push ML Success`,
    `Verify migration ORDER`, `CodeQL`, `Analyze (python)`, `Analyze (javascript)`,
    `Validate PR Title (conventional commit) / validate-pr-title`, `Zizmor / zizmor`.
  - That makes 21 contexts. `check-openapi` (breaking API changes) is **never** required, like
    upstream (F-58, D-38). It still runs on every PR.
  - Upstream's "…Success" aggregators accept skipped jobs, so the disabled ML jobs keep them green.

### 4. Release (D-9, D-15, D-19, D-30, D-31)

- **Registry:** ghcr.io only. Images publish through upstream's `docker.yml` on a published
  GitHub Release (F-27, F-32).
- **Versioning:**
  - Fork tags are named `v<upstream X.Y.Z>-custom.<n>`. `n` starts at 1 for every new upstream
    base and increments per fork release on that base.
  - `package.json` versions stay upstream's, so the mobile app sees a normal server version.
  - The running build is identifiable via `IMMICH_SOURCE_REF`.
  - Known and accepted quirk: by semver ordering, `3.4.2-custom.1` sorts before `3.4.2`.
- **`mise //:fork:release`** is a mise file task in `mise-tasks/fork/release`, a new file that
  needs no edit to upstream's `mise.toml` (F-60). Its `--dry-run` flag runs the guards, computes the tag and writes the notes file
  without tagging or pushing (D-33). Its steps:
  1. **Guards:** clean working tree, on `main`, `main` == `origin/main`, latest CI on `main`
     green, `main` based on an upstream stable tag (derive the base).
  2. **Tag:** compute the next free `<base>-custom.<n>`, show the commits since the last fork
     release, and ask for a single confirmation.
  3. **Publish:** `git tag`, `git push origin <tag>` (that tag only), then
     `gh release create <tag> --notes-file <generated>`.
  4. **Verify:** `gh run watch` the Docker workflow, then verify that
     `ghcr.io/noahzuch/immich-server:<tag>` exists (Q-5).
  5. **Deploy instructions:** print them with values filled in: create a DB dump first; set the
     `.env` values `IMMICH_FORK_VERSION=<tag>` and `IMMICH_VERSION=<base>`; run
     `docker compose pull && docker compose up -d`; smoke-test. The script never touches the server.
- **Release notes**, assembled per release:
  - **Header:** fork name, upstream base, server image, matching ML image
    `ghcr.io/immich-app/immich-machine-learning:<base>`, and links to skipped upstream releases.
  - **"Fork features":** commit subjects of `<base>..<tag>`, excluding all `chore(fork):` commits
    (the two infra commits and later fork-tooling changes).
  - **Upstream notes:** upstream's original notes for the **target base only**
    (`gh release view <base> -R immich-app/immich`), with every `@user` neutralised so upstream
    contributors are not notified (F-55).
- **Deployment** on the server (Docker Compose):
  - Upstream's `docker-compose.yml` stays unmodified.
  - A server-side `docker-compose.override.yml` sets
    `immich-server.image: ghcr.io/noahzuch/immich-server:${IMMICH_FORK_VERSION}`.
  - `.env` keeps `IMMICH_VERSION=<base>` for ML and adds `IMMICH_FORK_VERSION=<tag>`.
  - Real values never enter the repo.
- **Backup & restore** (`docs/fork/releasing.md`) links upstream's `backup-and-restore.md` (F-54)
  and adds:
  - **Before each deployment:** create an on-demand DB dump, verify it shows the old version, and
    note the old env values. No per-deployment file backup is needed, because migrations don't
    touch files; the regular 3-2-1 file backups are assumed.
  - **After deploying:** smoke-test right away (version, fork features, basic browsing). Before
    deploying, the release should also have been smoke-tested in `mise dev` (D-19).
  - **Rollback:** set the old env values, restore the DB via CLI (the old server refuses the newer
    DB), run `docker compose up -d`, and verify immediately. Caveat: anything uploaded after the
    dump exists as files but is missing from the restored DB.
  - **"Exit: back to upstream":** while D-5 holds, switching to upstream's image of the same base
    needs no restore.

### 5. Upgrade (D-23..D-25, D-27)

`docs/fork/upgrading.md` is the procedure. A Claude Code skill (`.claude/skills/fork-upgrade/SKILL.md`)
tells the agent to read the doc and execute it step by step. After **each** step, the agent stops,
reports what happened, and waits for the user. The steps:

1. **Preflight:** clean tree, on `main`, `main` == `origin/main`. Derive the current base (the
   newest upstream stable tag in `main`'s history). List open feature PRs, which will need
   rebasing after the swap (D-18).
2. **Fetch & choose target:**
   - `git fetch upstream --tags`. Upstream's tags land in the local tag namespace (F-52); later
     steps don't contact upstream.
   - List the stable releases newer than the base. The user picks the target, and any target ≤ base
     is refused.
   - Present upstream's release notes of **every** release between base and target, in order. Warn
     on breaking changes, migrations and a major-version jump (mobile app, D-38).
3. **Rebase on a separate branch:** `git switch -c upgrade/<target> main`, then
   the rebase below. `main` stays untouched.
4. **Generated files, per replayed commit:**
   - On conflict, take the current base's version.
   - Regenerate with `mise //:open-api` / `mise //:sql`. This needs a built server and the dev
     Postgres running.
   - Fold the result into that same commit. Commits that touch API sources without a conflict are
     regenerated too, so every rebased commit is self-consistent.
   - Mechanism: `git rebase --onto <target> <base> upgrade/<target> --exec 'mise //:fork:regen-if-needed'`,
     a file task that regenerates when the replayed commit touches API sources or generated files
     and amends the commit. Verified in a spike, including the conflict case (F-59).
   - Generated files are never hand-merged.
5. **Local checks:**
   - `mise //server:checklist` and `mise //web:checklist` + `mise //web:check`.
6. **CI via draft PR:** push `upgrade/<target>` and open a **draft PR into `main` titled
   `chore(fork): upgrade to <target> [do not merge]`**. The conventional title passes the required
   PR-title check (D-35, D-38). A red `check-openapi` is reviewed, not ignored: expected if
   upstream's changes caused it (F-58), a stop if fork commits did (D-38). The PR exists only to run CI, because pushing a branch triggers
   nothing (F-51). It is never merged, because a squash merge would destroy the patch stack (D-27).
7. **Swap:** after CI is green and the user approves:
   - **Close the draft PR first.** GitHub would otherwise mark it as merged once its head lands
     on `main` (D-35).
   - `git push --force-with-lease origin upgrade/<target>:main` (admin bypass).
   - Delete the branch.
   - Rebase open feature branches onto the new `main`.
8. **Release:** run `mise //:fork:release` (§4).

### 6. Development environment & daily workflow (D-10, D-14, D-17)

- **Setup:**
  - Upstream's way: `mise trust`, `mise install`, `mise x -- pnpm i`.
  - `mise dev` runs the Docker stack with hot reload.
  - Tests, lint and codegen run on the host via `mise //<dir>:<task>`. `mise //server:build`
    builds the Rust addon first (F-37).
- **Machine fixes:**
  - Move `eval "$(mise activate zsh)"` in `~/.zshrc` below the nvm block (don't add a second
    activation).
  - Raise Docker Desktop memory to 16 GB.
- **Workflow:**
  1. For bigger features: nessy brainstorm → plan.
  2. Branch `feat/<topic>` or `fix/<topic>`.
  3. Local Definition of Done.
  4. PR against `noahzuch/immich` `main`.
  5. CI and user review.
  6. Squash merge.
- **Definition of Done (D-17):**
  - Per touched component, `mise //server:checklist` / `mise //web:checklist` +
    `mise //web:check` pass, and `format-fix` is clean.
  - New code has tests at the tier AGENTS.md prescribes.
  - API change → `mise //:open-api` + `mise //:sql` committed.
  - New strings → en+de + `mise //:i18n:format-fix`.
  - UI feature → verified in `mise dev`, with a screenshot or description in the PR.
  - User-visible feature → `docs/fork/README.md` feature list updated.
  - The PR has a conventional-commit title, a what/why/how-tested description, and green CI,
    including the OpenAPI breaking-change check and the mobile Dart client checks.
  - Full e2e runs are left to CI.

### 7. Agent instructions & guardrails (D-11, D-16)

- **Root `CLAUDE.md`** (fork-owned, new file):
  - It starts with `@AGENTS.md`. Then a **"Fork overrides"** section that wins on conflict:
    - The patch-stack and rebase rules.
    - Never Sync fork / `git push --tags`.
    - No DB changes; additive API changes only.
    - en+de i18n.
    - Nothing secret/personal committed.
    - Upstream's LLM, PR-text, feature-freeze and good-first-issue rules apply **only** to PRs
      sent to immich-app/immich.
  - The Definition of Done.
  - The release procedure (run `mise //:fork:release`; tag scheme D-9).
  - Links to `docs/fork/*` and the upgrade skill.
- **`.claude/rules/`:** path-scoped rules, e.g. `server/src/schema/**` → ASK FIRST,
  `i18n/**` → en+de, `.github/workflows/**` → ASK FIRST; changes only as `chore(fork):` commits.
- **`.claude/settings.json`:**
  - Allowlist: `mise //…`, read-only git, read-only `gh pr view/checks/run`.
  - PreToolUse hook `.claude/hooks/guard.sh` **blocks**:
    - `gh repo sync`;
    - `git push --force`/`-f` (only `--force-with-lease` is allowed);
    - `git push --tags` (D-33, F-52);
    - Edit/Write on generated files (`open-api/immich-openapi-specs.json`,
      `packages/sdk/src/fetch-client.ts`, `mobile/generated/openapi/**`, `server/src/queries/*.sql`).
  - For `gh pr create` targeting `immich-app/*`, the hook returns **"ask"**: the user must confirm
    the contribute-back flow (D-16, D-33, Q-11).
- **Repo defaults:** `gh repo set-default noahzuch/immich` (Q-7).
- **Gitignore:** `.claude/settings.local.json`, `CLAUDE.local.md` (D-11). No repo ignore rules for
  deployment files, which live on the server only (D-15, D-33).

### 8. Documentation & decision records (D-12)

- **`docs/fork/`:**
  - `README.md` — what the fork is, feature list, rules, links.
  - `development.md` — setup and machine fixes.
  - `upgrading.md` — §5.
  - `releasing.md` — §4 incl. server template, backup/restore, rollback, exit.
- **Decision records** are nessy brainstorms, one folder per topic:
  `docs/nessy/specs/YYYY-MM-DD_<topic>/{spec.md,decisions.md}`. `.nessy/config.yml`
  `brainstorming.outputFile` becomes `docs/nessy/specs/YYYY-MM-DD_spec-name/spec.md`.
- No ADR folder. Nothing goes into upstream's Docusaurus docs.

### 9. Bootstrap order (implementation, D-33)

1. Machine fixes (§6).
2. Git: add `upstream` with push disabled, fetch tags, `gh repo set-default`.
3. Reset `main` to the newest stable upstream release (force-push; nothing custom exists yet).
4. Commit [1] `chore(fork): CI adjustments`, pushed directly. This is the one-time bootstrap
   exception (D-35): no ruleset exists yet, and the unadjusted CI would hang.
5. GitHub settings: disable workflows, ruleset.
6. Commit [2] `chore(fork): tooling & docs` via PR + squash merge: CLAUDE.md, `.claude/`, `docs/fork/`, `mise-tasks/fork/`, `fork-upstream-check.yml`,
   nessy config, this spec folder.
7. Publish the first release `<base>-custom.1` as an end-to-end test (AC-9, AC-16, resolves Q-5).

### 10. Open assumptions carried into implementation

| ID | Status | How it is handled |
|---|---|---|
| Q-1 | Accepted assumption | Additive-only API rule; Check OpenAPI in the Definition of Done |
| Q-2 | Accepted assumption | Smoke test on first deployment |
| Q-5 | Largely resolved (F-62) | Final confirmation by AC-16 on the first release |

Closed: Q-4 (not relied on), Q-6 (user: ignore), Q-7 (mitigated by set-default), Q-8 (F-60),
Q-9 (F-59), Q-11 (F-61), Q-12 (D-38).

## Acceptance Criteria

**Git & branch model**

- AC-1: The local repo SHALL have an `upstream` remote fetching from immich-app/immich whose push
  URL is disabled.
  DoD: `git remote get-url upstream` = `https://github.com/immich-app/immich.git` and
  `git remote get-url --push upstream` = `DISABLED`.
- AC-2: `main` SHALL consist of an upstream stable release tag followed by
  `chore(fork): CI adjustments`, then `chore(fork): tooling & docs`, then only conventional-commit
  commits.
  DoD: `T=$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' origin/main)` succeeds.
  `git log --reverse --format=%s $T..origin/main | head -2`, with any trailing ` (#N)` stripped,
  prints exactly those two subjects in that order. Every subject from line 3 on matches
  `^(feat|fix|perf|refactor|docs|test|chore)(\([^)]+\))?!?: `.
- AC-3: `gh` SHALL default to the fork.
  DoD: `gh repo set-default --view` = `noahzuch/immich`.
- AC-4: `git rerere` SHALL NOT be enabled.
  DoD: `git config --get rerere.enabled` prints nothing or `false`.

**CI**

- AC-5: Exactly 9 workflows SHALL be active: the 8 kept workflows of §3 plus
  `fork-upstream-check.yml`. The 19 listed in §3 SHALL be disabled.
  DoD: `gh workflow list --all --json name,state` matches these lists (scripted comparison exits 0).
- AC-6: After bootstrap, the jobs of the kept workflows SHALL NOT use upstream's self-hosted
  runners unless disabled with `if: ${{ false }}`.
  DoD: `grep -n 'runs-on: mich' .github/workflows/test.yml .github/workflows/docker.yml` returns no
  hits (disabled workflows such as `build-mobile.yml` are out of scope), and the `e2e-tests-ml` job
  in `test.yml` and the `machine-learning` and `retag_ml` jobs in `docker.yml` each carry
  `if: ${{ false }}`.
- AC-7: (removed — workflow drift check dropped, D-37.)
- AC-8: When `main` is pushed, the Docker workflow SHALL build the server image and SHALL NOT run
  the ML image build job.
  DoD: `gh run view <docker run on main> --json jobs` shows "Build and Push Server" succeeded and
  every "Build and Push ML" job is `skipped` or absent.
- AC-9: When a fork release is published, the Docker workflow SHALL NOT run the Docker Hub
  `mirror` job.
  DoD: on the first release's Docker run, `gh run view <run> --json jobs` shows "Mirror to Docker
  Hub" as `skipped` or absent.
- AC-10: `server/Dockerfile` build metadata SHALL point to the fork.
  DoD: `grep -nE 'IMMICH_(REPOSITORY|REPOSITORY_URL|BUILD_URL|BUILD_IMAGE_URL|SOURCE_URL)=' server/Dockerfile | grep -c immich-app` = 0.
- AC-11: `main` SHALL require a pull request (0 approvals), linear history, and the 21 required
  checks listed in §3. `check-openapi` SHALL NOT be a required check. It SHALL have an admin bypass
  actor and SHALL NOT have a non-fast-forward rule.
  DoD: `gh api repos/noahzuch/immich/rules/branches/main` shows `pull_request` with
  `required_approving_review_count: 0`, `required_linear_history`, a `required_status_checks`
  entry whose contexts equal the 21 exact strings of §3 (scripted set comparison exits 0), and no
  `non_fast_forward` rule. `gh api repos/noahzuch/immich/rulesets/<id> --jq '.bypass_actors'`
  contains an entry with `actor_type: "RepositoryRole"` for the admin role.
- AC-12: When a stable upstream release newer than the fork's base exists, `fork-upstream-check.yml`
  SHALL open an issue within 7 days, and SHALL NOT open a duplicate if one is already open.
  DoD: the workflow file has a weekly `schedule` cron and a `workflow_dispatch` input that
  overrides the detected base. `gh workflow run fork-upstream-check.yml -f base=<older stable tag>`
  creates exactly one issue (`gh issue list --search "<newest release tag>"` = 1). A second run
  creates none.

**Release**

- AC-13: If the working tree is dirty, the branch is not `main`, `main` ≠ `origin/main`, the
  latest `main` CI is not green, or `main` is not based on an upstream stable tag, `release.sh`
  SHALL abort with a message naming the failed guard and SHALL NOT create or push a tag.
  DoD: for each condition, `mise //:fork:release --dry-run` exits non-zero with the guard name,
  and `git ls-remote --tags origin` is unchanged.
- AC-14: When fork tags already exist on the current base, `release.sh` SHALL propose
  `<base>-custom.<n+1>`. When none exist, it SHALL propose `<base>-custom.1`.
  DoD: `--dry-run` output in both situations shows the expected tag.
- AC-15: The generated release notes SHALL contain:
  - the fork header (base, server image, ML image, and links to skipped upstream releases when
    the base changed);
  - a "Fork features" list without the two infra commits;
  - upstream's notes of the base version with no active `@mentions`.

  DoD: on the `--dry-run` notes file:
  - `grep -c 'Fork features'` ≥ 1;
  - `grep -cE '^- chore\(fork\):'` = 0;
  - `grep -cE 'immich-machine-learning:v[0-9]'` ≥ 1;
  - `grep -nE '(^|[^`A-Za-z0-9])@[A-Za-z0-9-]+'` returns no hits;
  - in a fixture where the base jumped over an intermediate release, `grep -c 'releases/tag/'` ≥ 1.
- AC-16: When a fork release is published, the server image with exactly that tag SHALL exist on
  ghcr.io.
  DoD: `docker manifest inspect ghcr.io/noahzuch/immich-server:<tag>` exits 0 (first release
  resolves Q-5).
- AC-17: Fork tooling SHALL NOT push all tags.
  DoD: `grep -rnE '^[[:space:]]*git push[^#]*--tags' mise-tasks/fork` returns no hits (only executable
  script lines, not docs or the hook), and the hook test of AC-23 blocks `git push --tags`.
- AC-18: `docs/fork/releasing.md` SHALL contain:
  - the server override/env template using placeholders only;
  - the pre-deploy DB-dump step;
  - the rollback with CLI DB restore;
  - the "Exit: back to upstream" section.

  DoD:
  - each of `Backup`, `Rollback`, `Exit: back to upstream` and `IMMICH_FORK_VERSION` greps ≥ 1;
  - `grep -cE 'Create Database Dump|pg_dump'` ≥ 1 and `grep -c 'psql'` ≥ 1;
  - placeholders only: `grep -cE 'IMMICH_FORK_VERSION=<'` ≥ 1 and
    `grep -cE 'IMMICH_(FORK_)?VERSION=v?[0-9]'` = 0.

**Upgrade**

- AC-19: `docs/fork/upgrading.md` SHALL describe the 8 steps of §5. The skill SHALL instruct the
  agent to read it, stop after every step, report, and wait for the user.
  DoD:
  - `upgrading.md` has 8 numbered step headings.
  - `.claude/skills/fork-upgrade/SKILL.md` references `docs/fork/upgrading.md`.
  - The skill contains the phrases "stop after each step", "report" and "wait for the user"
    (each `grep -ci` ≥ 1).
  - `/skills` lists `fork-upgrade`.
- AC-20: When the user picks an upgrade target ≤ the current base, the procedure SHALL refuse it.
  When the target spans several upstream releases, it SHALL present the release notes of each of
  them in order.
  DoD: `upgrading.md` step 2 contains both rules (grep for "refuse" and "each release"). In the
  first upgrade, the agent's step-2 report has one notes section per intermediate release.
- AC-21: When an upgrade rebase completes, every commit in the stack that touches API sources or
  generated files SHALL contain up-to-date generated files.
  DoD: with the dev Postgres running, for each commit `C` in `<target>..upgrade/<target>` touching
  `server/src/{controllers,dtos,repositories,schema}/`, `open-api/` or `server/src/queries/`:
  `git checkout C && mise //server:build && mise //:open-api && mise //:sql && git diff --exit-code`
  passes.
- AC-22: If the draft PR `chore(fork): upgrade to <target> [do not merge]` for an upgrade branch
  does not show all required checks green, or is still open, the procedure SHALL NOT replace `main`.
  DoD:
  - `gh pr checks <n>` exits 0.
  - Its last check completion time precedes the `force_push` entry for `main` in
    `gh api repos/noahzuch/immich/activity?ref=main`.
  - The PR is closed unmerged (`gh pr view <n> --json state,mergedAt` → CLOSED, null).

**Agent setup & guardrails**

- AC-23: If Claude attempts `gh repo sync`, `git push --force`/`-f` without lease, `git push --tags`,
  or Edit/Write on a listed generated file, the guard hook SHALL block it. If Claude attempts
  `gh pr create` targeting `immich-app/*`, the hook SHALL return an "ask" decision. It SHALL allow
  `git push --force-with-lease` and normal edits.
  DoD: feeding sample PreToolUse JSON for each case to `.claude/hooks/guard.sh` yields exit 2 for
  the blocked cases, an `"ask"` permission decision for the upstream PR case, and exit 0 for the
  allowed cases (scripted test).
- AC-24: `CLAUDE.md` SHALL import `@AGENTS.md` and contain a "Fork overrides" section that
  declares precedence over AGENTS.md and lists the overrides of §7.
  DoD:
  - `head -n 5 CLAUDE.md | grep -c '@AGENTS.md'` = 1 and `grep -c '^## Fork overrides' CLAUDE.md` = 1.
  - The section contains "take precedence".
  - Each of `Sync fork`, `push --tags`, `de.json`, `server/src/schema`, `immich-app/immich` and
    `secrets` greps ≥ 1.
- AC-25: (removed — Q-6 closed by user decision.)
- AC-26: Personal Claude files SHALL be git-ignored.
  DoD: `git check-ignore .claude/settings.local.json CLAUDE.local.md` prints both paths.

**Docs & environment**

- AC-27: `docs/fork/README.md`, `development.md`, `upgrading.md` and `releasing.md` SHALL exist,
  and the README SHALL contain a feature-list section.
  DoD: `ls docs/fork/{README,development,upgrading,releasing}.md` succeeds and
  `grep -ci 'features' docs/fork/README.md` ≥ 1.
- AC-28: nessy SHALL write each brainstorm into its own folder (local setting; `.nessy/` is git-ignored by nessy, D-41).
  DoD: `grep -c "outputFile: 'docs/nessy/specs/YYYY-MM-DD_spec-name/spec.md'" .nessy/config.yml` = 1.
- AC-29: A new interactive shell in the repo SHALL use mise's pinned Node.
  DoD: `zsh -ic 'cd ~/Documents/Projects/immich && node -v'` equals the Node version pinned in
  `mise.toml`.
- AC-30: Docker SHALL have at least 16 GB of memory.
  DoD: `docker info --format '{{.MemTotal}}'` ≥ 15000000000.
- AC-31: When a fork commit adds a key to `i18n/en.json`, the same commit SHALL add that key to
  `i18n/de.json`.
  DoD: for every commit `C` in `<base>..main`, the keys added to `i18n/en.json` by `C` are a
  subset of `git show C:i18n/de.json | jq -r 'paths|join(".")'`. A small script loops over
  `git rev-list <base>..main` and exits 0.

## Boundaries

- **ALWAYS:**
  - Base `main` on an upstream **release tag**. Change it only via squash-merged PRs or the
    upgrade swap (D-14, D-26). The one-time bootstrap steps 3–4 of §9 are the only exception (D-35).
  - Keep one commit per feature, scoped by feature (D-18).
  - Regenerate generated files instead of hand-merging them, per commit, during rebase (D-25).
  - Take a DB dump before every deployment, smoke-test in `mise dev` before and on the server right after deploying (D-19, D-30).
  - Run the upgrade on an `upgrade/<target>` branch and validate it via the do-not-merge draft PR
    before replacing `main` (D-27).
  - Stop after each upgrade step and report to the user (D-23).
  - Add new UI strings to `en.json` and `de.json` (D-7).
  - Meet the Definition of Done before opening a PR (D-17).
  - Push only the specific release tag (F-52).
- **ASK FIRST:**
  - Any change under `server/src/schema/` or any new migration (D-5).
  - Any change to an upstream workflow beyond the CI adjustments commit, or enabling a disabled
    workflow (D-8).
  - Choosing an upgrade target, and the swap force-push to `main` (D-24, D-27).
  - Any PR towards immich-app/immich (contribute-back flow, D-16; the hook asks, pushes to `upstream` are disabled).
  - Changing an existing API contract (D-38).
  - Implementation style (isolated vs. integrated) for each new feature (D-13).
- **NEVER:**
  - Use GitHub "Sync fork" or `gh repo sync` on `main` (D-4/D-26, F-17).
  - Run `git push --tags`, or `git push --force` without lease.
  - Merge the upgrade draft PR, or push the swap before closing it (D-27, D-35).
  - Bump `package.json` versions (D-9).
  - Break existing API contracts used by the official mobile app (D-38).
  - Hand-edit generated files (F-49, AGENTS.md).
  - Commit secrets, credentials, real `.env` or server configuration (D-3, D-15).
  - Copy upstream release notes with active `@mentions` (D-31).
  - Edit upstream `AGENTS.md` files for fork rules (D-11).

## Out of Scope

- Implementing the timeline features themselves. Each gets its own brainstorm/spec (D-13).
- Mobile app builds (Android/iOS) and custom ML images or ML changes (D-2).
- Custom database migrations and the migration machinery (D-5; to be revisited).
- Docker Hub publishing (D-9).
- Own Weblate or translations beyond German (D-7).
- Making the repo private / detaching the fork (D-3).
- `git rerere` and pre-upgrade safety tags (D-26, D-28).
- Automated deployment to the server. Deployment stays manual (D-15).
- ADR folder and docs inside upstream's Docusaurus site (D-12).
