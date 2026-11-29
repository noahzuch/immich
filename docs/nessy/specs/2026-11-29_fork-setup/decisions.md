# Decision Journal — Private immich fork: release, CI, contribution & AI-pairing setup

## Journal

### Established Facts

F-1: [verified] The repo is a fork of immich-app/immich hosted privately at `github.com:noahzuch/immich`; only `origin` remote exists (no `upstream` remote yet), single branch `main`, ~10.5k commits of upstream history. (Source: `git remote -v`, `git branch -a`)

F-2: [assumed] Goal: extend immich with custom features for the user's private photo server; user wants a ready setup (CLAUDE.md + more) to develop together with Claude. (Source: user prompt)

F-3: [REFUTED] 42 workflow steps use `immich-app/devtools/actions/create-workflow-token` with secrets `PUSH_O_MATIC_APP_CLIENT_ID/KEY` (an upstream GitHub App). These secrets do not exist in the fork, so most workflows will fail as-is. (Source: grep over `.github/workflows/*`)
     Erratum: "most workflows will fail" was wrong — the action is designed with a fallback to `github.token` when the app token cannot be created, and fork runs got past it. Corrected in F-26.

F-4: [verified] Workflows also depend on `immich-app/devtools` composite actions (`use-mise`, `pre-job`, `success-check`, `sticky-comment`) and reusable workflows (`multi-runner-build.yml`, `shared-zizmor.yml`, `shared-pr-require-conventional-commit.yml`). (Source: grep)

F-5: [verified] Two jobs use a self-hosted runner `mich` (`build-mobile.yml:78`, `test.yml:206`); a fork has no such runner. (Source: grep)

F-6: [verified] Upstream-only secrets in use: Cloudflare (docs deploy), DockerHub, Weblate, Terraform state, Android keystore, App Store Connect / iOS signing. (Source: grep)

F-7: [verified] Images publish to `ghcr.io`; `docker/docker-compose.yml` references `ghcr.io/immich-app/immich-server` and `immich-machine-learning`. (Source: `docker.yml`, `docker-compose.yml`)

F-8: [verified] Toolchain managed by `mise` (monorepo mode; node 24, pnpm 11, java 21, ffmpeg, extism…); components: server (NestJS), web (SvelteKit), mobile (Flutter), machine-learning (Python), cli, docs, e2e, plugins. Upstream dev docs live in `docs/docs/developer/` (setup, architecture, testing, database-migrations, pr-checklist, devcontainers). No CLAUDE.md exists. (Source: `ls`, `mise.toml`)

F-9: [verified] `.nessy/config.yml` was just initialized with `rules: []`; nessy rules can bind file globs to required standards docs. (Source: `.nessy/config.yml`)

F-10: [verified] User synced upstream into `main` (now at `b4b0f78a5`, upstream PR #33741); still no `upstream` remote locally, so the sync was presumably done via GitHub "Sync fork" or a pull. `main` currently contains zero custom commits. (Source: `git log`, `git remote -v`)

F-11: [verified] The repo is a real GitHub fork (`fork: true`, parent `immich-app/immich`) and is **public**, not private; default branch `main`. Contradicts the "private repo" framing in F-2 — see Q-3. (Source: `gh api repos/noahzuch/immich`)

F-12: [verified] GitHub docs for "Sync fork" / `POST /repos/{o}/{r}/merge-upstream` do not specify which upstream branch is used when the fork branch name does not exist upstream; the endpoint can fast-forward or create a merge commit and fails (409) on conflicts; web UI then offers a PR. (Source: docs.github.com REST branches + "Syncing a fork", fetched 2026-11-29)

F-13: [assumed] Pushes made with the default `GITHUB_TOKEN` cannot create/update files under `.github/workflows/`; an automated mirror of upstream (which changes workflows often) would need a PAT/App token with `workflows` permission. (Source: recall of GitHub behaviour, not verified)

F-14: [verified] User's project is a long-lived downstream: keeps changes on top of immich, pulls in **only upstream releases** (tags), and may contribute selected features back upstream. (Source: user statement)

F-15: [assumed] GitHub "Sync fork" syncs branch commits from upstream `main` (all development commits, not release-scoped) and does not sync tags; tags must be fetched from an `upstream` remote locally. (Source: recall + F-12; tag behaviour not verified)

F-16: [verified] The GitHub fork relationship is a repository-level property (`fork: true`, `parent: immich-app/immich`, see F-11), independent of branch layout or local git remotes. The "forked from immich-app/immich" label and the ability to open PRs against immich remain regardless of the branch model; a local `upstream` remote is purely client-side plumbing. (Source: `gh api repos/noahzuch/immich` fields)

F-17: [assumed] The "Sync fork" button cannot be disabled on a GitHub fork; removing it requires detaching the fork via GitHub Support, which also drops the fork label and easy upstream PRs. Whether a branch protection rule / ruleset on `main` blocks a UI sync is unknown (see Q-4). (Source: recall, not verified)

F-18: [verified] No single authoritative standard exists for downstream forks; recurring patterns are (a) periodic merge of upstream into the fork branch, (b) rebase/patch-stack re-applied per upstream version (e.g. "<version>-patched" branches), (c) squash-merge upstream. LLVM community consensus: rebase is fine while divergence is small and history private; once public or diverged, merge upstream to avoid rewriting shared history (CHERI, Sony merge upstream). Kernel maintainer docs: do not rewrite published history. (Source: web search 2026-11-29 — die-antwort.eu 2016, gruchalski.com 2024, amboar.github.io 2021, discourse.llvm.org/t/68027, kernel.org rebasing-and-merging)

F-19: [verified] Tooling exists that treats upstream `.github/` changes specially: `BierDav/fork-kit` opens one sync PR per upstream update and holds upstream `.github/` changes for human review by default — confirms workflow drift is a known pain point for downstream forks. (Source: github.com/BierDav/fork-kit README)

F-20: [verified] GitHub branch protection has a "Lock branch" option with an "allow fork syncing" sub-setting, implying fork sync is gated only on locked (read-only) branches; no evidence found that ordinary protection rules ("require PR") block Sync fork; admins bypass protection by default. Q-4 remains open. (Source: github.blog changelog label/branches; docs.stacklok.com branch_protection_allow_fork_syncing; docs.github.com about-protected-branches)

F-21: [verified] User leans towards a rebase/patch-stack model and wants custom changes to stay compatible with (and cleanly separable from) upstream changes, so they remain contributable. (Source: user statement)

F-22: [verified] immich server migrations are kysely migrations in `server/src/schema/migrations/`, named `<ms-epoch-timestamp>-<Name>.ts` (109 files). The runtime migrator (`server/src/repositories/database.repository.ts:509-521`) uses `FileMigrationProvider` with `allowUnorderedMigrations: this.configRepository.isDev()` — i.e. **ordered mode in production**. Migrations run automatically at server start. (Source: code read)

F-23: [verified] Upstream additionally keeps an `ORDER` manifest (`server/src/schema/migrations/ORDER`) maintained by `@immich/sql-tools` (`migrations sync-order` / `verify-order`); it is a CI/tooling check (`.github/workflows/migration-order.yml`, `draft-release.yml`, append-only vs base), not used by the runtime migrator. Generate flow: `mise //server:migrations generate <name>` then `sync-order`. (Source: `docs/docs/developer/database-migrations.md`, workflow files, grep)

F-24: [verified] Kysely ordered mode: migrations sorted by name; if a pending migration sorts before an already-executed one, the server throws "corrupted migrations: expected previously executed migration X to be at index N … New migrations must always have a name that comes alphabetically after the last executed migration" and runs nothing. With `allowUnorderedMigrations: true`, all pending migrations run in name order. Independently of that flag, an executed migration that is missing (renamed/removed) fails with "previously executed migration X is missing". (Source: kysely `src/migration/migrator.ts` master, fetched 2026-11-29)

F-25: [verified, derived from F-22/F-24] **Risk for any fork with custom migrations (merge or rebase alike):** a custom migration C created at time T is deployed; a later upstream release contains migration U whose timestamp is < T (upstream PRs are often open for weeks) → U sorts before executed C → production server refuses to start after upgrade. Re-stamping C on rebase is impossible once C was executed (missing-migration error). The rebase model does not worsen this; it only adds a trivial `ORDER` file conflict per rebase. (Source: reasoning over F-22..F-24)

F-26: [verified] `create-workflow-token` falls back to `${{ github.token }}` if app-token creation fails ("Create an app token, with fallback to github.token"). In the fork, Actions are enabled, all 27 upstream workflows are `active`, and the upstream sync push (2026-11-29) triggered them: Docker built server (amd64+arm64) and some ML variants successfully; ML `rocm`/`openvino` jobs (runner `pokedex-large`) and `Build Mobile` sit queued indefinitely (self-hosted runners absent, see F-5); `Static Code Analysis` failed in Dart analyze (mobile). (Source: `immich-app/devtools/actions/create-workflow-token/action.yml`; `gh workflow list`, `gh run list/view` on noahzuch/immich)

F-27: [verified] `docker.yml` publishes to `ghcr.io/${{ github.repository_owner }}` (→ `ghcr.io/noahzuch/...` in the fork) on push to `main`/`release/*`, PRs and published releases; server image built from `server/Dockerfile` with context `.`. It mixes server and ML builds in one workflow, so ML jobs needing `pokedex-large` cannot be disabled without editing the file. `test.yml` similarly has `web-lint` on runner `mich`. GitHub can disable whole workflows via repository settings (`gh workflow disable`), not individual jobs; that setting lives outside the code and survives rebases. (Source: workflow files, `gh workflow list`)

F-28: [verified] Upstream workflow churn is high: commits touching `.github/workflows/` — 55 in the last 3 months, 118 in 6 months, 207 in 12 months (~4–5 per week). Hot files (6 months): `test.yml` 43, `build-mobile.yml` 38, `prepare-release.yml` 32, `docker.yml` 21. Largest category is Renovate dependency bumps (`chore(deps)`, `chore(github-action)`) that rewrite pinned action SHAs throughout the files. (Source: `git log --since … -- .github/workflows`)

F-29: [verified] Upstream releases roughly weekly (v3.3.0 2026-10-07 … v3.4.2 2026-11-18, incl. `-rc.N` pre-releases). Release tags are cut on `release/vX.Y` branches and are **not ancestors of upstream `main`** (`v3.4.2...main`: diverged, 69 commits only on the tag side). The fork's local clone currently has no tags (no `upstream` remote). Our `main` currently equals upstream `main` HEAD (F-10), i.e. it is *not* based on a release and contains unreleased commits. (Source: `gh release list`, `gh api compare`, `gh api branches`, `git tag`)

F-30: [verified] Self-hosted runner references in workflows relevant to server/web: `test.yml` `web-lint` (`runs-on: mich`, region unchanged in last 12 months; introduced 2025-04), `test.yml` ML GPU test matrix (`pokedex-dgpu-nvidia-pascal`, `pokedex-dgpu-nvidia-ampere`, `pokedex-igpu-intel-jasperlake`, …), `docker.yml` ML `openvino`/`rocm` `runner-mapping: pokedex-large` (lines changed once in 12 months, 2026-10-02). Other e2e/medium jobs use GitHub-hosted `ubuntu-latest`/`ubuntu-24.04-arm`. So a minimal "neutralise self-hosted runners" patch touches a handful of rarely-changed lines, while the bulk of churn (F-28, SHA bumps) lands elsewhere. (Source: grep; `git log -L` / `-S` on those regions)

F-31: [verified] Upstream release process = `prepare-release.yml` (merge Weblate translations; `mise //:release --type …` bumps versions in package files; commits as `immich-push-o-matic[bot]`; cuts `release/vX.Y` branch; only allowed from `main` or `release/*`) + `draft-release.yml` (requires `release/*` branch; tags `v<package.json version>`; builds/signs mobile APK; generates notes via `mise //:notes`; creates & publishes GitHub Release). Both are tightly bound to upstream's branch model, translations and mobile signing. On upstream `main`, package versions read `3.4.0-rc.0`; real versions are only set on release branches (explains F-29). (Source: workflow files, `package.json`)

F-32: [verified] `docker.yml` builds on `release: published` with docker/metadata-action tag rules: `type=semver,pattern={{version}},prefix=v` (→ full version tag), `{{major}}` only when highest in line, `release` raw tag only for non-prerelease & highest overall, plus `type=ref,event=branch` (`main`) and `commit-<sha>` on pushes. The `mirror` (Docker Hub) job runs on every non-prerelease `release` event and needs upstream DockerHub secrets. (Source: `.github/workflows/docker.yml:185-216`)

F-33: [verified] Translations: community translates in upstream's Hosted Weblate; Weblate opens a PR (author `app/hosted-weblate`) into immich-app/immich updating `i18n/*.json` (90 locale files). `merge-translations.yml` (run during upstream's release prep) locks Weblate, flushes pending translations, squash-merges that PR, unlocks. The resulting commits (e.g. `chore(web): update translations (#33351)`) are part of upstream history and therefore of release tags — the fork receives them automatically by rebasing onto a release tag. The workflow needs `WEBLATE_TOKEN` and only acts on upstream's Weblate PR. (Source: `.github/workflows/merge-translations.yml`, `git log -- i18n/de.json`)

F-34: [assumed] New UI strings added by custom features (keys in `i18n/en.json`) will not be translated by Weblate; other locales fall back to English unless translated manually in the fork. (Source: reasoning; fallback behaviour not verified)

F-35: [verified] `web-lint` moved to self-hosted `mich` in upstream commit `bc5875ba8` ("chore: multithreaded web linting", 2025-04-23), which switched `npm run lint` to parallel `lint:p` — i.e. purely for speed on a many-core machine, not a functional requirement. (Source: `git show bc5875ba8`)

F-36: [verified] Server version shown to clients comes from `package.json` (upstream release value, F-31). Build metadata is injected as env in `server/Dockerfile:141-149` and exposed via config (`config.repository.ts:289-297`): `IMMICH_BUILD`, `IMMICH_SOURCE_REF` (git ref, e.g. the tag), `IMMICH_SOURCE_COMMIT` are build args, but `IMMICH_REPOSITORY`, `IMMICH_BUILD_URL`, `IMMICH_BUILD_IMAGE_URL`, `IMMICH_SOURCE_URL` are **hard-coded to immich-app/immich**. (Source: code read)

F-37: [verified] Upstream dev setup (docs/docs/developer/setup.md): install mise → `mise trust` + `mise install` → `mise x -- pnpm i` → `mise dev` (= `docker compose -f docker/docker-compose.dev.yml up`, hot reload; services immich-server, immich-web, immich-machine-learning, redis, database (Postgres on :5432), init). Server contains a Rust addon (`native/`) built in the container; to run server tests/tasks on the host: `mise //native:node:build` (or `mise //server:build`). Tasks: `mise //<ns>:<task>`, list via `mise tasks ls --all`. A devcontainer (`.devcontainer/devcontainer.json`) reusing the dev compose also exists. The old `Makefile` is gone after the sync. (Source: docs + `mise.toml:106-112` + compose file)

F-38: [REFUTED in part] Developer machine: Apple M3 Max, 16 cores, 64 GB RAM; Docker 29.9.2 with only ~8 GB RAM allotted to the Docker VM; mise installed (Homebrew); an nvm Node 24.20.0 precedes mise's pinned Node 24.15.0 in `PATH` → host commands may run a different Node than the pinned one. (Source: `docker info`, `sysctl`, `$PATH`)
     Erratum: the pinned version "24.15.0" was read before the user's upstream sync; after the sync `mise.toml` pins Node 26.13.1. Corrected in F-63.

F-39: [verified] Upstream ships agent instructions since 2026-10-29 (`fc30140e6`, "chore: add CLAUDE.md" — but it only adds `AGENTS.md` files, no `CLAUDE.md`): root `AGENTS.md` (21 lines) plus `server/`, `web/`, `mobile/`, `native/`, `machine-learning/`, `e2e/` `AGENTS.md` (138 lines total). They hold architecture rules (server layering controllers→services→repositories, Kysely, Zod DTOs; web SvelteKit/Svelte 5 runes, `#lib/*` imports, query/mutation patterns), "skills" (add endpoint, regenerate OpenAPI via `mise //:open-api`, schema change, tests per tier), and conventions (all tasks via `mise //<dir>:<task>`; never hand-edit generated files; no code comments; conventional-commit PR titles). They are upstream-maintained and arrive with every rebase. (Source: file read)

F-40: [verified] Several upstream AGENTS.md rules conflict with fork decisions: "No PRs of LLM-generated code" and "Do not generate PR titles, descriptions…" (upstream contribution policy; the fork is co-developed with Claude), "Only edit `i18n/en.json`" (contradicts D-7 en+de), feature-freeze and `good first issue` rules (upstream process). Rules like "no code comments", mise-only tasks, generated-file bans, and architecture patterns remain valid. (Source: AGENTS.md vs D-7, F-2)

F-41: [verified] Upstream has no ADRs. Architecture/process docs: `docs/docs/developer/architecture.mdx`, `directories.md`, `pr-checklist.md`, `testing.md`, `database-migrations.md`, `setup.md`; style enforced by ESLint/Prettier configs (`server/eslint.config.mjs`, `web/eslint.config.js`, `.prettierrc`s) and CI; PR template `.github/pull_request_template.md` includes an LLM-usage disclosure section. (Source: `find`, file read)

F-42: [verified] Claude Code instruction loading (code.claude.com/docs/en/memory.md, settings.md, permissions.md, checked 2026-11-29): AGENTS.md is read natively (≥ v2.1.277) **only if no CLAUDE.md / CLAUDE.local.md / .claude/CLAUDE.md exists** in the working dir or parents (default setting `claude-md-or-agents-md`); a subdirectory AGENTS.md loads on demand when Claude touches a file there, if that dir has no CLAUDE.md. Recommended reuse: `@AGENTS.md` import at the top of CLAUDE.md (no double read). Nested CLAUDE.md files load on demand. `.claude/rules/*.md` with `paths:` frontmatter load when matching files are read/edited; without `paths` they load at launch. Shared settings/hooks/permissions → `.claude/settings.json` (committed; allow rules need workspace trust); personal → `.claude/settings.local.json`, `CLAUDE.local.md` (gitignore manually). CLAUDE.md is guidance only; hard enforcement needs `permissions.deny` or PreToolUse hooks. Undocumented: whether a root CLAUDE.md suppresses *nested* AGENTS.md auto-loading (see Q-6). (Source: claude-code-guide agent citing those docs)

F-43: [verified] Where upstream documents things: contributor rules → `CONTRIBUTING.md` (links to docs site); dev setup/architecture/testing/migrations/PR checklist → `docs/docs/developer/*` (Docusaurus site docs.immich.app); agent rules → `AGENTS.md` files; user-facing upgrade + versioning policy → `docs/docs/install/upgrading.md`; release process → **not documented in prose**, only encoded in workflows (`prepare-release.yml`, `draft-release.yml`) + `misc/release/notes.tmpl`; decisions → no ADRs, live in PR/issue/Discord discussions. (Source: `find`/`grep` over docs, misc, root)

F-44: [verified] Upstream versioning policy (`docs/docs/install/upgrading.md:29-40`): semver; breaking API/deployment changes limited to major versions; mobile app typically compatible with current and prior major, server only with matching major; **downgrading — even within the same minor — is not supported**; no backports. (Source: file read)

F-45: [verified] immich is licensed AGPLv3 (README badge, `LICENSE`); a publicly hosted modified server must offer its source to network users — the public fork (D-3) satisfies this. (Source: README, LICENSE; legal reading assumed)

F-46: [verified] User's planned features (all server+web, consistent with D-2): (a) timeline "Include shared" — also show assets others shared in albums the user is a member of; (b) filter timeline by album incl. "not in any album", and show album membership in the timeline; (c) stretch: replace a live photo's still image with another frame from its video. User is open to either changing the main web timeline or adding a new, more customisable page. (Source: user statement)

F-47: [verified] Timeline architecture: server `GET` time-bucket endpoints (`server/src/controllers/timeline.controller.ts`, DTO `server/src/dtos/time-bucket.dto.ts`) already accept filters `userId`, `albumId`, `personId`, `tagId`, `withPartners`, `visibility`, `key/slug` — but no "assets from shared albums" or "not in any album" filter (search has a deprecated flat `isNotInAlbum`, `search.dto.ts:47`); bucket responses carry no album membership. Web: a reusable `<Timeline>` component (`web/src/lib/components/timeline/`, `timeline-manager`) is composed by thin route pages (photos, favorites, archive, partners, tags, people, albums, …) — a new route page can reuse it. Churn: those timeline files + `asset.repository.ts` + `timeline.service.ts` had 183 commits in 12 months (55 in 3). (Source: code read, `git log`)

F-48: [verified] Upstream policy: "Sharing/Asset ownership" is feature-frozen (CONTRIBUTING.md, AGENTS.md) → feature (a) is unlikely to be accepted upstream; feature (b) touches no frozen area. (Source: CONTRIBUTING.md, AGENTS.md)

F-49: [assumed] Any API change regenerates committed generated files (`open-api/immich-openapi-specs.json`, `packages/sdk/src/fetch-client.ts`, `mobile/generated/openapi/`, `server/src/queries/*.sql`); since upstream changes these on nearly every release, rebasing a feature commit that touched them will conflict there almost every time — resolution is to take upstream's version and regenerate (`mise //:open-api`, `mise //:sql`), never hand-merge. (Source: AGENTS.md generated-file list + F-28-style churn reasoning; conflict frequency not measured)

F-50: [verified] Upstream provides aggregate check tasks: `mise //server:checklist` (= `:ci-unit` + `:ci-medium` + `migrations verify-order`) and `mise //web:checklist` (= `:ci-unit` + `:lint`); further tasks `//server:{lint,check,test,test-medium,format}`, `//web:{lint,check,test,test-medium,format}`, `//:open-api`, `//:sql`, `//:i18n:format-fix`. (Source: `mise tasks ls --all`, `server/mise.toml:77-84`, `web/mise.toml:61-65`)

F-51: [verified] Triggers of kept workflows: `test.yml` (workflow_dispatch, pull_request, push to main/release/*), `check-openapi.yml` (workflow_dispatch, pull_request), `migration-order.yml` (pull_request, push), `docker.yml` (workflow_dispatch, push, pull_request, release), `codeql-analysis.yml` (push, pull_request, schedule). Pushing an arbitrary branch such as `upgrade/v3.5.0` triggers **none** of them; a pull request triggers all PR-based checks (the same ones required on `main`). (Source: `on:` blocks of the workflow files)

F-52: [verified] Git tags have no per-remote namespace: `git fetch upstream --tags` stores upstream's tags (and the commits they reference) in the local `refs/tags/`, side by side with the fork's own tags; afterwards commands like `git rebase --onto v3.5.0 …` resolve locally without naming the remote. Consequences: fork tags must never collide (guaranteed by the `-custom.<n>` suffix, D-9); never `git push --tags` (would copy all upstream tags into the fork) — release pushes only its own tag explicitly. (Source: git ref semantics; user question)

F-53: [verified] Rollback semantics: every release tag keeps its commit reachable, so `main` can be restored with `git push --force-with-lease origin <tag>^{commit}:main`. Untagged states of `main` (features merged after the last release) become unreferenced after an upgrade force-push (only local reflog ~90 days). A deployed rollback additionally needs a DB restore: an older server refuses to start when the DB contains newer migrations ("…already applied to this database but is not in this version of Immich… Downgrades are not supported", `server/src/repositories/database.repository.ts:408-411`). (Source: git semantics; code read)

F-54: [verified] Upstream backup/restore (`docs/docs/administration/backup-and-restore.md`): DB holds paths + metadata only, photos/videos live in `UPLOAD_LOCATION` (critical: `library/`, `upload/`, `profile/`; regenerable: `thumbs/`, `encoded-video/`); automatic daily DB dumps (default 02:00, keep 14) into `UPLOAD_LOCATION/backups`; on-demand dump via Administration > Job Queues > Create job > "Create Database Dump"; restore via Administration settings ("Restore database backup", creates a restore point, runs migrations, health check, auto-rollback on failure) or CLI (`pg_dump`/`psql` via `docker exec immich_postgres`); backup filenames carry the Immich version and the UI flags version mismatches; filesystem backups are the operator's job (3-2-1 recommended, template cron script in docs/guides). (Source: file read)

F-55: [verified] `gh release view <tag> -R immich-app/immich --json body` returns upstream's release-note markdown verbatim; it contains contributor @mentions (v3.4.2: 5 distinct `@user`), full PR URLs (`https://github.com/immich-app/immich/pull/N`, no bare `#N`), and a "Full Changelog" compare link. Copying @mentions verbatim into a fork release would notify those upstream contributors on every fork release. (Source: `gh release view v3.4.2 -R immich-app/immich`)

F-56: [verified] Upstream's `main` rules are readable via `gh api repos/immich-app/immich/rules/branches/main`: PR with 1 approval, non-fast-forward blocked, linear history, plus required status checks — repo ruleset: Unit Test Mobile, ShellCheck, Unit Test ML, Test Web, Run Dart Code Analysis, Medium Tests (Server), Docker Build & Push Server Success, SQL Schema Checks, Build and sign Android, Docker Build & Push ML Success, Weblate Lock Check Success, End-to-End Tests Success, Analyze (python), Analyze (javascript), CodeQL, Docs Build, Lint Web, OpenAPI Clients, Test & Lint Server, Unit Test CLI, Unit Test CLI (Windows), End-to-End Lint, validate-release-label, Verify migration ORDER; org rulesets: Approval Check, "Validate PR Title (conventional commit) / validate-pr-title", "Zizmor / zizmor". Upstream does **not** require the Check OpenAPI breaking-change job. Aggregator jobs (`success-check-*`, `if: always()`) use `immich-app/devtools/actions/success-check`, which passes when all needed jobs are `success` or `skipped` and fails on `failure`/`cancelled`. `success-check-e2e` needs `e2e-tests-ml` → removing that job would break the aggregator, disabling it via `if: false` keeps it green. (Source: gh api; `test.yml:720-728`; devtools `actions/success-check/action.yml`)

F-57: [verified] `check-openapi.yml` jobs are unnamed (`check-openapi`, `check-mobile-patches`), so their status-check contexts are the job ids. (Source: workflow file)

F-58: [verified] `check-openapi.yml` was added upstream on 2026-02-18 (#26223, by a community contributor) after an accidental API break in v2.5.4. Job `check-openapi` runs oasdiff `breaking` comparing the PR's spec against `raw.githubusercontent.com/${{ github.repository }}/main/open-api/immich-openapi-specs.json` with `fail-on: ERR`; `check-mobile-patches` verifies newly required fields have a Dart backward-compat patch. Neither is a required check upstream (F-56); breaking changes are shipped deliberately (in majors, per F-44) and labelled `changelog:breaking-change`, which `.github/release.yml` groups in release notes. No other workflow uses oasdiff. Implication for the fork: on an upgrade draft PR the base is the fork's old `main`, so any upstream breaking change between bases makes `check-openapi` fail — as a required check it would block upgrades across upstream majors. (Source: workflow file, `git show c4c7f9431`, `gh pr view 26223`, `.github/release.yml`)

F-59: [verified] Spike (scratch repo): `git rebase --onto v2 v1 <branch> --exec <script>` runs without an editor, executes the script after each replayed commit, and `git commit --amend --no-edit` inside the script folds regenerated files into that commit (each commit's generated file matched its own sources). In a conflict case, after resolving and `git rebase --continue`, the exec still ran for the conflicted commit and amended it. Resolves Q-9. (Source: scratchpad spike q9, 2026-11-29)

F-60: [verified] Spike with mise 2026.11.10 using the repo's monorepo layout (`experimental_monorepo_root`, `config_roots`): executable file tasks under `mise-tasks/fork/<name>` are discovered as `//:fork:<name>` (runnable via `mise run //:fork:upgrade`), as are tasks in a root `mise.local.toml`. So fork tasks can be added as **new files** without editing upstream's `mise.toml`. Resolves Q-8 (chosen: `mise-tasks/fork/`, committed; `mise.local.toml` is conventionally local/gitignored). (Source: scratchpad spike q8)

F-61: [verified] Claude Code PreToolUse hooks can return `hookSpecificOutput.permissionDecision: "ask"` (exit 0, JSON on stdout) to prompt the user; `"deny"` or exit code 2 blocks the call and feeds the reason/stderr back to Claude; exit 2 wins over JSON. Resolves Q-11. (Source: code.claude.com/docs/en/hooks.md "PreToolUse decision control", via claude-code-guide agent; wording paraphrased)

F-62: [verified] docker/metadata-action README: `{{version}}` is "{{major}}.{{minor}}.{{patch}} (can include pre-release)"; "Pre-release (rc, beta, alpha) will only extend {{version}} (or {{raw}})". So tag `v3.4.2-custom.1` should yield `v3.4.2-custom.1` (with `prefix=v`) and no `{{major}}` tag; README does not name "custom" explicitly → final confirmation by AC-16 on the first release. gh CLI docs do not state the default base repo for a fork clone; locally `gh repo set-default --view` reports no default set. (Source: github.com/docker/metadata-action, cli.github.com manual pages, local gh)

F-63: [verified] After the upstream sync, `mise.toml` pins Node 26.13.1 / pnpm 12.22.0. Machine fix applied 2026-11-29 together with the user (outside the repo, per user: machine-specific, not committed): `eval "$(mise activate zsh)"` moved below the nvm block in `~/.zshrc` (backup `~/.zshrc.bak-20261129`); a clean login shell in the repo resolves `node` to mise's 26.13.1. Machine fixes are removed from committed docs (user decision). (Source: `grep mise.toml`, clean `zsh -ilc` check)

F-64: [verified] Implementation findings (2026-11-29): (a) issues are disabled on the fork (`hasIssuesEnabled: false`) → `fork-upstream-check.yml` cannot open issues until enabled; (b) `.nessy/.gitignore` contains `*`, so `.nessy/config.yml` is ignored and its change is local-only unless force-added; (c) `build-mobile.yml` (disabled, unedited) still contains `runs-on: mich`; (d) a new ghcr.io package is private by default → server pull needs `docker login ghcr.io` or the package made public; (e) `retag_ml` in `docker.yml` re-tags `ghcr.io/noahzuch/immich-machine-learning:main-<variant>` when ML is not rebuilt — those images never exist in the fork (`docker manifest inspect` fails), so it would fail "Docker Build & Push ML Success". (Source: implementation subagent report, verified diff review)

F-65: [verified] Tag `v3.4.2` does not contain upstream's `AGENTS.md` files (added on upstream `main` 2026-10-29, not on `release/v3.4`); they arrive with the next minor (v3.5.0). `v3.4.2` pins Node 24.22.1. `main` HEAD is 354 commits ahead of `v3.4.2`. (Source: `git cat-file -e v3.4.2:AGENTS.md`, `git show v3.4.2:mise.toml`)

## Decisions & Rationale

D-1: [accepted] **Fork strategy: track upstream closely.** Regularly merge upstream releases; keep custom changes small and isolated to minimise merge conflicts.
- Evaluated: (1) track upstream closely, (2) occasional upstream merges, (3) hard fork / fully independent.
- Rejected (2): large, painful merges when they do happen.
- Rejected (3): user would own security fixes, DB migrations and mobile compatibility alone.
- Chosen because: user choice; keeps security fixes and new upstream features flowing in for a single-maintainer private server.
- Consequence: edits to upstream-owned files (incl. `.github/workflows/*`) must be minimal; custom code needs clear separation.

D-2: [accepted] **Customisation scope: server + web only.** The official immich mobile app is used against the private server; no custom mobile or ML builds.
- Evaluated: (1) server+web, (2) +Android signed APK, (3) +iOS, (4) +machine-learning.
- Rejected (2)/(3): signing keys / Apple developer account and certificate handling not worth it for now.
- Rejected (4): no ML customisation planned.
- Chosen because: user choice; releases reduce to Docker images buildable on free GitHub runners.
- Consequence: custom server API changes must stay backwards-compatible with the official mobile app version in use (see Q-1). Mobile/iOS/Android CI jobs can be disabled in the fork. ML image can be consumed from upstream unchanged (see Q-2).

D-3: [accepted] **Repo stays a public GitHub fork.** Resolves Q-3.
- Evaluated: (1) migrate to a detached private repo, (2) keep public fork.
- Rejected (1): user does not need privacy; would lose GitHub fork features.
- Chosen because: user choice.
- Consequence: nothing personal (domains, server config, secrets, credentials) may be committed — becomes a Boundary rule.

D-4: [superseded-by D-26] **Branch & upgrade model: rebased patch stack on `main` + release tags.** Refines D-1 (track upstream) with F-14 (releases only) and F-21.
- `main` (default branch) = latest adopted upstream release tag + custom commits on top; one squash-merged commit per feature.
- Local `upstream` remote → `immich-app/immich`; only release tags are adopted.
- Upgrade: `git fetch upstream --tags` → `git rebase --onto <new-tag> <old-tag> main` → resolve per feature → tests → `git push --force-with-lease` → tag. `git rerere` enabled.
- Releases: tags `<upstream-version>-custom.<n>` (e.g. `v2.4.0-custom.1`); tags keep every deployed state reachable.
- "Sync fork" button on `main` MUST NOT be used (F-15, F-17, Q-4).
- Contributing back: branch from `upstream/main`, cherry-pick feature commit, PR to immich.
- Evaluated: (a) pure upstream mirror `main` + custom default branch, (b) custom work on `main` with merges of release tags, (c) rebase onto release tags with a single force-pushed `main` + tags, (d) rebase with immutable per-version branches `release/vX.Y.Z`.
- Rejected (a): mirror tracks upstream development, not releases (F-15) — adds a branch that is never deployed.
- Rejected (b): user prefers a clean, per-feature, contributable patch stack (F-21).
- Rejected (d): many branches and default-branch switching each upgrade; tags give the same reachability.
- Chosen because: single developer → force-push cost is low; per-feature commits keep changes separable and upstreamable; conforms to the "rebase while divergence is small" guidance (F-18).

D-5: [accepted] **No custom database schema changes / migrations for now.** Resolves the immediate exposure to F-25.
- Evaluated: (1) fork patch `allowUnorderedMigrations: true` + additive-only custom migrations, (2) separate custom migrator (own folder + own tracking table, runs after upstream), (3) avoid custom DB changes until a feature really needs one (YAGNI).
- Chosen (3): user choice; no feature requires DB changes yet; avoids carrying migration machinery.
- Deferred, not rejected: (1) is the recommended path when the first DB-changing feature arrives; (2) if many DB-heavy features are expected. Decision must be revisited (ASK FIRST) before any change under `server/src/schema/`.

D-6: [accepted] **CI: reuse upstream workflows + one minimal "fork CI adjustments" commit + disable unneeded workflows via repo settings.**
- The adjustments commit sits at the bottom of the patch stack (D-4) and only neutralises self-hosted-runner jobs (F-30); unneeded workflows are disabled via `gh workflow disable` (settings, not code → no rebase conflicts, F-27).
- Evaluated: (1) this, (2) own `fork-*` workflows delegating to upstream `mise` tasks, (3) generator script re-deriving fork workflows from upstream on each rebase, (4) patching upstream workflows broadly.
- Rejected (2): misses new upstream jobs/checks (user concern: "we would miss all the upstream changes").
- Rejected (3): too much machinery for one developer.
- Rejected (4): F-28 churn → conflicts nearly every upgrade.
- Chosen because: picks up all upstream CI evolution on rebase; the lines patched change ~0–1×/year (F-30).
- Exact job/workflow keep/disable list: to be determined (in progress).

D-7: [accepted] **Custom UI strings: English + German by hand.** Every new i18n key added by a custom feature MUST be added to `i18n/en.json` and `i18n/de.json` in the same commit. Upstream translations arrive via release tags (F-33); other locales fall back (F-34).
- Evaluated: (1) English only, (2) English + German manually, (3) own Weblate.
- Chosen because: user choice; German is the household language need; own Weblate is overkill.

D-8: [accepted] **Workflow keep/disable list** (details for D-6).
- KEEP (enabled): Test, Check OpenAPI, Docker, Migration Order, CodeQL, Zizmor, PR Conventional Commit, Cache Cleanup.
- DISABLE via repo settings (`gh workflow disable`): Build Mobile, Static Code Analysis, Update F-Droid Repo, Prepare new release, Draft new release, Merge translations, CLI Build, Update Immich SDK, Docs build, Docs deploy, Docs destroy, Weblate checks, Auto-close PRs, Close likely duplicates, Pull Request Labeler, PR Label Validation, Preview label, Fix formatting, Backport.
- "Fork CI adjustments" commit: `test.yml` `web-lint` → GitHub-hosted runner; remove `e2e-tests-ml` GPU job; `docker.yml` skip ML image builds and the Docker Hub `mirror` job (F-32).
- Rationale: keep everything that guards server/web correctness and mobile-API compatibility (mobile unit tests, OpenAPI client + breaking-change checks — protects Q-1); drop mobile builds, upstream release/translation/publishing machinery (F-31, F-33) and issue/PR bots. **Auto-close PRs MUST be disabled**: its `close_llm` job closes PRs disclosing LLM use, which every Claude-assisted PR does.
- Upstream release prep (Prepare/Draft/Merge translations) is replaced by tag + GitHub Release triggering upstream `docker.yml` (F-31, F-32, Q-5); no version bumps in the fork.

D-9: [accepted] **Release mechanics: ghcr.io only; tags `v<upstream X.Y.Z>-custom.<n>`; app version never bumped; Dockerfile build URLs pointed at the fork.**
- Registry: `ghcr.io/noahzuch/immich-server` via upstream `docker.yml` + built-in token (F-27, F-32). Docker Hub rejected: extra account/secret, pull rate limits, no benefit for a private server; `mirror` job skipped (D-8).
- Versioning: `n` starts at 1 for every new upstream patch version and increments per fork release on that base (e.g. `v3.4.2-custom.1`, `v3.4.2-custom.2`, then `v3.5.0-custom.1`). `package.json` versions stay upstream's (mobile compatibility, F-36). Running build identifiable via `IMMICH_SOURCE_REF` (F-36). Known quirk: semver orders `3.4.2-custom.1` before `3.4.2`; accepted. `+custom.n` rejected: `+` invalid in Docker tags.
- Release steps: tag on green `main` → push tag → `gh release create <tag> --generate-notes` → upstream `docker.yml` builds/pushes (Q-5 to verify on first release); wrapped in a script/mise task with guard checks.
- `server/Dockerfile` hard-coded `IMMICH_REPOSITORY`/`*_URL` lines (F-36) are changed to the fork in the "fork CI adjustments" commit.
- Evaluated alternatives for versioning: independent fork semver (v1.0.0…) — rejected: loses visible link to upstream base.

D-10: [accepted] **Dev environment: upstream's way — `mise dev` Docker stack + mise-managed tools on the host** for tests, lint, codegen (also how Claude runs them). Plus two machine fixes: raise Docker Desktop VM memory from ~8 GB to 16 GB; move `eval "$(mise activate zsh)"` in `~/.zshrc` from line 4 to after the nvm block (lines 6–8) so mise's pinned Node wins (F-38).
- Evaluated: (1) mise dev + host tools, (2) devcontainer, (3) only DB in Docker, server/web natively.
- Rejected (2): Claude runs on the host → every command would need `docker exec`.
- Rejected (3): leaves upstream's documented path; more self-maintained setup.
- Chosen because: matches upstream docs 1:1 (F-37), so upstream guides/troubleshooting apply.
- Shell fix: move the existing line rather than adding a second `mise activate` (a second activation re-registers hooks; moving is the clean fix).

D-11: [accepted] **Agent instructions: fork-owned root `CLAUDE.md` importing `@AGENTS.md`, with a "Fork overrides" section that wins on conflict; plus path-scoped `.claude/rules/` and shared `.claude/settings.json`.**
- CLAUDE.md content: `@AGENTS.md` import; fork overrides (patch-stack/rebase workflow D-4, never "Sync fork", no DB changes D-5, en+de i18n D-7, no personal data D-3, upstream LLM/PR-text/feature-freeze/good-first-issue rules apply only to PRs sent to immich-app/immich F-40); release procedure D-9; pointers to fork docs.
- `.claude/rules/` (path-scoped, F-42) for e.g. `i18n/**`, `.github/workflows/**`, `server/src/schema/**`; hard bans via `permissions.deny`/hooks in `.claude/settings.json`; personal stuff in `.claude/settings.local.json` / `CLAUDE.local.md` (gitignored).
- Evaluated: (1) this, (2) edit upstream AGENTS.md files, (3) separate fork doc without CLAUDE.md relying on native AGENTS.md loading.
- Rejected (2): rebase conflicts on upstream-maintained files; fork rules would leak into upstream PRs.
- Rejected (3): no mechanism for fork rules to take precedence over conflicting upstream rules (F-40).
- Chosen because: only new files → no rebase conflicts; upstream AGENTS.md improvements keep flowing in. Nested AGENTS.md loading verified per Q-6.

D-12: [accepted] **Fork documentation & decision records.**
- `docs/fork/README.md` (what the fork is, feature list, rules, links), `docs/fork/development.md`, `docs/fork/upgrading.md`, `docs/fork/releasing.md` — short docs, each explaining a mise task/script that performs the actual procedure (mirrors upstream's "process in code" style, F-43).
- Decision records = nessy brainstorm outputs, one folder per topic: `docs/nessy/specs/YYYY-MM-DD_<topic>/{spec.md,decisions.md}`; `.nessy/config.yml` `brainstorming.outputFile` changes to `docs/nessy/specs/YYYY-MM-DD_spec-name/spec.md` (current flat path would overwrite `decisions.md` per brainstorm). This brainstorm's journal was moved to `docs/nessy/specs/2026-11-29_fork-setup/decisions.md`.
- Evaluated: (1) docs/fork + nessy journals, (2) additionally classic ADRs `docs/fork/adr/NNNN-*.md`, (3) fork docs inside upstream Docusaurus `docs/docs/`.
- Rejected (2): duplicates decision journals.
- Rejected (3): needs disabled docs build (D-8) and causes rebase conflicts.
- Chosen because: new files only; matches upstream documentation style; CLAUDE.md links to these.

D-13: [accepted] **Feature implementation style decided per feature by its future.**
- Fork-only features (e.g. "Include shared", F-48): maximally isolated — new route pages reusing upstream components (e.g. `<Timeline>`, F-47), new server endpoints in new files (own controller/service/DTOs), only minimal wiring edits in upstream registration files.
- Possibly-upstreamable features (e.g. album filter): implemented the upstream way inside upstream code (e.g. new optional filters on existing timeline API), following AGENTS.md, so the feature commit can be cherry-picked into an upstream PR unchanged.
- The choice is made explicitly in each feature's brainstorm/spec.
- Generated files (F-49) are never hand-merged during rebase: take upstream's version, regenerate.
- Evaluated: (1) per feature, (2) always isolated, (3) always integrated.
- Rejected (2): contributing back would require a rewrite. Rejected (3): maximal conflicts in timeline hotspots (F-47).
- Chosen because: user choice; balances rebase cost against contribution option (F-14).

D-14: [accepted] **Daily workflow: feature branch → PR to the fork → CI → squash merge; `main` protected with admin bypass.**
- Flow: (bigger features: nessy brainstorm → plan) → branch `feat/<topic>` / `fix/<topic>` → Claude runs local tests/lint → PR against `noahzuch/immich` `main` (never against immich-app/immich) → upstream CI suite (D-8) → user review → squash merge with conventional-commit title = one commit per feature (D-4).
- Ruleset on `main`: require PR + green required checks; repository admin may bypass (needed for the post-rebase `--force-with-lease` push, D-4, and emergencies).
- Evaluated: (1) PR per feature, (2) direct commits to main, (3) mixed.
- Rejected (2): problems surface only after landing on main; no review of Claude's changes. Rejected (3): blurry boundary, weakens protection.
- Chosen because: user choice; CI + review gate before the patch stack changes.

D-15: [accepted] **Deployment: Docker Compose on the server; deployment config stays on the server only.**
- User runs immich via Docker Compose; upstream's standard layout keeps `docker-compose.yml` + `.env` in a folder on the server (F-7 compose refs).
- Upstream compose uses one `IMMICH_VERSION` for both server and ML images; a fork tag like `v3.4.2-custom.1` does not exist for upstream's ML image (D-2, Q-2). Therefore: server-side `docker-compose.override.yml` overrides only `immich-server.image: ghcr.io/noahzuch/immich-server:${IMMICH_FORK_VERSION}`; `.env` keeps `IMMICH_VERSION=<upstream base>` for ML and adds `IMMICH_FORK_VERSION=<fork tag>`. Upstream `docker-compose.yml` stays unmodified.
- `docs/fork/releasing.md` documents this as a template without real values (D-3).
- Evaluated: (a) config only on server, (b) separate private repo, (c) public `deploy/` folder in the fork.
- Rejected (b): extra repo for a two-line override. Rejected (c): risk of leaking personal values; not needed.
- Chosen because: user choice / upstream default.

D-16: [accepted] **Hard guardrails for Claude Code + git** (CLAUDE.md is guidance only, F-42).
- `upstream` remote push URL set to `DISABLED` (no pushes to immich-app/immich possible via git).
- `gh repo set-default noahzuch/immich` (see Q-7) + PreToolUse hook blocks `gh pr create` targeting `immich-app/*` unless explicitly the contribute-back flow approved by the user.
- Hook blocks `gh repo sync`; blocks `git push --force`/`-f` (only `--force-with-lease` allowed).
- Hook blocks Edit/Write on generated files: `open-api/immich-openapi-specs.json`, `packages/sdk/src/fetch-client.ts`, `mobile/generated/openapi/**`, `server/src/queries/*.sql` (regeneration via mise still works).
- `.claude/rules/` path rule for `server/src/schema/**`: ASK FIRST (guidance, D-5 revisitable).
- `.claude/settings.json` allowlist: `mise //…` tasks, read-only git (`status/diff/log/fetch`), read-only `gh pr view/checks/run`.
- All in new files (`.claude/settings.json`, `.claude/hooks/guard.sh`, `.claude/rules/*.md`); never included in contribute-back cherry-picks.
- Chosen because: user accepted proposal; hard enforcement where mistakes are outward-facing or irreversible.

D-17: [accepted] **Definition of Done for every PR** (built on F-50).
- Always: per touched component `mise //server:checklist` and/or `mise //web:checklist` + `mise //web:check` green; `format-fix` clean; new code has tests at the tier AGENTS.md prescribes (service→unit, query→medium, endpoint→controller spec, web component→unit/page spec).
- Conditional: API change → `mise //:open-api` + `mise //:sql` regenerated and committed; new UI strings → `en.json` + `de.json` + `mise //:i18n:format-fix` (D-7); UI feature → verified in running `mise dev` stack (screenshot/description in PR); user-visible feature → `docs/fork/README.md` feature list updated.
- PR: conventional-commit title, description (what/why/how tested), CI green incl. OpenAPI breaking-change + mobile Dart client checks (D-8).
- Excluded locally: full e2e runs (CI covers them).
- Chosen because: user accepted; mirrors upstream CI so local green ≈ CI green.

D-18: [accepted] **Feature commit granularity = feature, not component** (clarifies D-4, D-14; user correction).
- One squash commit per feature may span server, web and generated files; conventional-commit scope names the feature (`feat(timeline): …`) or is omitted (`feat: …`), like upstream multi-component PRs.
- Feature branches (`feat/<topic>`) may contain any number of WIP commits; squash merge collapses them. After each upstream-upgrade rebase, open feature branches are rebased onto the new `main`; keep feature branches short-lived.
- Patch-stack order on `main`: upstream tag → [1] `fork: CI adjustments` → [2] `fork: tooling & docs` → feature commits.

### Pre-mortem (Step 6) — "mid-2027, the fork setup failed badly"

D-19: [accepted] **FM-1 Irreversible broken upgrade** (F-44: no downgrades). Mitigation: DB backup before every deployment (immich DB dump; backup/restore steps in `docs/fork/releasing.md`); release tooling refuses to tag unless `main` is based on an upstream release tag and CI on `main` is green; smoke test in `mise dev` before deploy. Lands in: Boundary ALWAYS (backup before deploy) + AC (release guard).

D-20: [superseded-by D-36] **FM-2 Stale patch stack** (upgrades postponed, conflict pile, abandoned fork). Mitigation: upgrade within ~2 weeks of an upstream release; scheduled workflow `fork-upstream-check.yml` (new file) opens an issue when a new upstream stable release exists; upgrade procedure automates the mechanical parts (designed in D-23+). Lands in: AC (issue within 7 days of release).

D-21: [superseded-by D-38] **FM-3 Official mobile app incompatible** (breaking API change in a feature, or upstream major bump while fork lags; F-44 server only matches same major). Mitigation: "Check OpenAPI" breaking-change job becomes a required check on `main`; API changes additive only; upstream major releases upgraded with priority and mobile app auto-update held back until then. Lands in: Boundary NEVER (break existing API contracts) + AC (required check).

D-22: [superseded-by D-37] **FM-4 Silent CI drift** (new upstream workflow auto-enabled, new self-hosted job, renamed required check). Mitigation: upgrade procedure lists new/changed workflow files and fails on any `runs-on` label not GitHub-hosted; new workflows explicitly kept or disabled. Lands in: AC (drift check).

FM-5 (privacy leak, e.g. screenshots of real photos in public PRs): **dismissed by user** ("not a problem"). The baseline D-3 rule (no secrets/credentials/server config committed) stays; no extra screenshot restriction.

### Upgrade & release procedure design (during/after pre-mortem)

D-23: [accepted] **Upgrade procedure form: `docs/fork/upgrading.md` (source of truth) + a Claude Code skill that triggers it.**
- The skill (`.claude/skills/fork-upgrade/SKILL.md`) tells the agent to read `docs/fork/upgrading.md` and execute it step by step, **stopping after each step to report what happened** (e.g. present upstream release notes) and wait for the user before continuing.
- Evaluated: (1) skill + deterministic helper scripts, (2) one bash script with `--continue`, (3) doc only, (4) doc + skill that executes the doc.
- Chosen (4): user choice — the doc stays readable/usable by a human, the skill makes the agent follow it with checkpoints. Small helper scripts remain allowed where the doc calls for deterministic checks (e.g. workflow drift check, D-22), but the doc is the procedure.
- Rejected (2): resume logic in bash is brittle; conflicts need judgement anyway. Rejected (3) alone: nothing makes the agent follow it consistently.

D-24: [accepted] **Upgrade target is chosen explicitly; release notes reviewed for every skipped version.**
- The user picks the target upstream release (need not be the newest); the procedure lists stable releases newer than the current base and suggests the newest, but never chooses silently. Targets older than or equal to the current base are refused (no downgrades, F-44).
- When the jump spans several releases, the agent presents the release notes of **each** intermediate release in order (breaking changes, migrations, major bump → mobile app warning, D-21) before rebasing.
- Rationale: user requirement; release tags live on `release/vX.Y` branches, not on upstream `main` (F-29) — the procedure works on tags only, independent of where upstream's branches are.

D-25: [accepted] **Generated files during rebase: always take upstream's version, then regenerate within the same replayed commit.**
- For every replayed commit that touches generated files (F-49) or the sources they derive from: resolve generated-file conflicts by taking the current base's version (upstream + already replayed commits), run `mise //:open-api` / `mise //:sql` (needs built server and running dev Postgres), stage the result into that commit, continue. Non-conflicting commits that touch API sources are regenerated too, so every rebased commit is self-consistent.
- Mechanism candidate: `git rebase --onto <new> <old> --exec <regen-if-needed script>` (see Q-9).
- Evaluated: (a) per-commit regeneration, (b) one trailing `chore(fork): regenerate` commit per upgrade.
- Rejected (b): feature commits would contain stale generated code; user wants every rebased commit correct.

D-26: [accepted] **Branch & upgrade model (supersedes D-4): as D-4, but without `git rerere`.** Rebased patch stack on `main` on top of an upstream release tag; local `upstream` remote; tags `<upstream>-custom.<n>` (D-9); never "Sync fork". `git rerere` is **not** enabled initially — conflicts are resolved manually; revisit when repeated identical conflicts become burdensome (user decision). Upgrade runs on a separate `upgrade/<tag>` branch; `main` is replaced only at the end (D-27).

D-27: [accepted] **Upgrade validates via a do-not-merge draft PR before replacing `main`.**
- Since pushing `upgrade/<tag>` triggers no CI (F-51), the procedure pushes the branch and opens a **draft PR into `main` labelled/titled "do not merge – upgrade CI"** to run the full PR CI suite (incl. e2e on GitHub runners, OpenAPI breaking-change check, migration order). It is never merged (a squash merge would destroy the patch stack).
- After CI green + user approval: `git push --force-with-lease origin upgrade/<tag>:main` (admin bypass, D-14), close the draft PR, delete the branch, rebase open feature branches.
- Evaluated: (a) draft PR, (b) `gh workflow run --ref` for dispatchable workflows only (test, check-openapi, docker — not migration-order/codeql), (c) local checks only.
- Rejected (b): incomplete coverage and differs from required PR checks. Rejected (c): failures surface only after `main` was replaced.

D-28: [accepted] **No `pre-upgrade/<tag>` safety tag before the upgrade swap.** Recoverable states of `main` are the release tags (F-53); an untagged `main` state (features merged after the last release) is accepted to become unreferenced after an upgrade force-push.
- Evaluated: (a) push `pre-upgrade/<target>` tag before swap, (b) rely on release tags only.
- Rejected (a): user decision — not needed.

D-29: [superseded-by D-31] **Release procedure = deterministic script `scripts/fork/release.sh` (mise task if Q-8 allows) + `docs/fork/releasing.md`; no skill.**
- Steps: (1) guards — clean tree, on `main`, `main` == `origin/main`, latest CI run on `main` green, `main` based on an upstream release tag (derive base); (2) compute next free `<base>-custom.<n>` (D-9), show commits since last release, single confirmation prompt; (3) `git tag` + `git push origin <tag>` (never `--tags`, F-52) + `gh release create <tag> --generate-notes`; (4) `gh run watch` the Docker workflow and verify the ghcr.io image tag exists (resolves Q-5 on first run); (5) print deploy instructions with values filled in (DB backup first, D-19; `.env` `IMMICH_FORK_VERSION`/`IMMICH_VERSION`, D-15; `docker compose pull && up -d`). The script never touches the server.
- Doc covers: what the script does, server override/.env setup, backup & restore.
- Evaluated: (a) doc + skill (like upgrade, D-23), (b) script + doc.
- Rationale: releasing contains no judgement calls (user observation), so a script is more reliable and works without the agent; upgrade keeps doc + skill because it needs judgement.

D-30: [accepted] **Backup & restore content of `docs/fork/releasing.md`**: link to upstream `backup-and-restore.md` (no duplication, F-54) + fork checklist. Before each deployment: on-demand DB dump (UI or CLI) verified with the old version; note current `IMMICH_FORK_VERSION`/`IMMICH_VERSION` as rollback targets; no per-deploy file backup (migrations don't touch files; regular 3-2-1 backups assumed). Rollback: restore old `.env` values → restore DB dump via CLI (old server refuses newer DB, F-53, so UI restore unavailable) → `docker compose up -d` → verify; caveat: uploads after the dump are missing from the DB → verify immediately after deploy. "Exit: back to upstream": while D-5 holds (no custom DB changes), switching to upstream's image of the same base version works without restore — documented as escape hatch and as an argument to keep D-5.

D-31: [accepted] **Release procedure (supersedes D-29): as D-29, but release notes are built by the script, not `--generate-notes`.**
- Script `scripts/fork/release.sh` (mise task if Q-8 allows) + `docs/fork/releasing.md`; steps as D-29: guards → next `<base>-custom.<n>` + one confirmation → `git push origin <tag>` (never `--tags`) → `gh release create <tag> --notes-file <generated>` → `gh run watch` Docker workflow + verify ghcr.io image tag (Q-5) → print deploy instructions (D-15, D-19, D-30).
- Notes = (1) custom header: fork name, upstream base version, server image `ghcr.io/noahzuch/immich-server:<tag>`, matching ML image `ghcr.io/immich-app/immich-machine-learning:<base>`, links to skipped upstream releases between the previous fork release's base and the current base; (2) "Fork features": commit subjects of `git log <base>..<tag>` excluding the two infra commits (`fork: CI adjustments`, `fork: tooling & docs`); (3) upstream's original notes of the **target/base version only**, fetched via `gh release view <base> -R immich-app/immich` (F-55), with every `@user` mention neutralised (e.g. wrapped in backticks) so upstream contributors are not notified.
- Evaluated for skipped versions: (1) target notes + links, (2) all intermediate notes in full. Chosen (1): user choice, short.
- Evaluated for notes source: GitHub `--generate-notes` (rejected: likely floods with upstream PRs after rebase, Q-10), script-built summary of own commits only (rejected: user wants upstream notes), upstream notes + header + fork features (chosen, user preference).

### Spec-finalisation details (Step 7/8)

D-32: [superseded-by D-33] **Implementation details not covered by earlier decisions**, surfaced by the grounded review:
- `scripts/fork/release.sh --dry-run`: runs all guards, computes the tag and writes the notes file without tagging/pushing (makes AC-12..14 testable).
- Guard hook additionally blocks `git push --tags` (enforces F-52); for `gh pr create` targeting `immich-app/*` the hook returns an **"ask"** permission decision (user prompt) instead of a hard block, so the approved contribute-back flow (D-16) remains possible (see Q-11).
- Required checks on `main` (D-14, D-21): Test, Check OpenAPI, Migration Order.
- `fork-upstream-check.yml` runs weekly (cron) and on `workflow_dispatch`, and does not open a duplicate issue for a release that already has one (D-20). It counts as a 9th active workflow (D-8 + D-20).
- ML image builds in `docker.yml` are disabled by a job-level `if: ${{ false }}` (1-line change); `check-workflows.sh` ignores jobs disabled this way when checking runner labels (D-8, D-22).
- `.gitignore` additions: `.claude/settings.local.json`, `CLAUDE.local.md`, `.env*`, `docker-compose.override.yml` (defence in depth for D-3/D-15, though deploy config lives on the server).
- Upgrade step 1 lists open feature PRs (they need rebasing after the swap, D-18).
- Bootstrap order (spec §9), incl. resetting `main` to the newest stable upstream release via force-push — derived from F-10, F-29, D-26; nothing custom is lost.

D-33: [accepted] **Spec-finalisation details, user-reviewed (supersedes D-32).**
- Accepted from D-32: (1) `release.sh --dry-run`; (2) hook blocks `git push --tags`, and returns "ask" for `gh pr create` to `immich-app/*` (Q-11); (4) `fork-upstream-check.yml` weekly + dispatch, no duplicate issues, 9th active workflow; (5) ML build job in `docker.yml` disabled via `if: ${{ false }}`, drift checker ignores such jobs; (7) bootstrap order (spec §9).
- Rejected from D-32: (6) `.gitignore` additions for `.env*` / `docker-compose.override.yml` — user: not needed (deploy config lives on the server, D-15). `.claude/settings.local.json` and `CLAUDE.local.md` gitignore remains from D-11.
- Item (3) required checks: pending, see D-34.
- Derived from F-56: `e2e-tests-ml` is disabled via `if: ${{ false }}` instead of removed (keeps `success-check-e2e` valid).

D-34: [superseded-by D-38] **Ruleset on `main`, modelled on upstream (F-56).**
- Require pull request (0 approvals — single developer), required status checks = upstream's list minus checks of disabled workflows and approvals: Test & Lint Server, Medium Tests (Server), SQL Schema Checks, Test Web, Lint Web, OpenAPI Clients, Unit Test CLI, Unit Test CLI (Windows), Unit Test ML, Unit Test Mobile, ShellCheck, End-to-End Lint, End-to-End Tests Success, Docker Build & Push Server Success, Docker Build & Push ML Success, Verify migration ORDER, CodeQL, Analyze (python), Analyze (javascript), Validate PR Title (conventional commit) / validate-pr-title, Zizmor / zizmor — **plus** the Check OpenAPI breaking-change job (D-21; not required upstream).
- Dropped vs upstream: Run Dart Code Analysis, Build and sign Android, Weblate Lock Check Success, Docs Build, validate-release-label (workflows disabled, D-8); Approval Check + 1 approval (single developer).
- Linear history required (consistent with squash merges).
- **No non-fast-forward (force-push) rule**: user decision — force push is the normal upgrade mechanism for the single developer. Repository admin is a bypass actor for the PR/required-checks rule so the upgrade swap push succeeds (D-14, D-27).
- Evaluated: upstream's full rule set incl. force-push block (rejected: user — "blocking them seems a bit silly"), minimal 3 checks (D-32 item 3; rejected in favour of reusing upstream's list).
- Resolves D-33 item (3).

D-35: [accepted — derived from second review; consequence of D-34] **Conventional titles for fork infra and upgrade PRs; swap ordering; bootstrap exception.**
- Because "Validate PR Title (conventional commit)" is required (D-34): infra commits are `chore(fork): CI adjustments` and `chore(fork): tooling & docs` (instead of `fork: …`, D-18); later fork-tooling changes land as further `chore(fork): …` commits; the upgrade draft PR is titled `chore(fork): upgrade to <target> [do not merge]` (refines D-27). Release-note "Fork features" exclude all `chore(fork):` commits (refines D-31).
- Upgrade swap: the draft PR is closed **before** `git push --force-with-lease … :main`, because GitHub marks a PR merged once its head lands on the base branch (refines D-27).
- Bootstrap: resetting `main` and pushing commit [1] are a documented one-time direct-push exception (no ruleset yet; unadjusted CI would hang); commit [2] and everything after go through PRs (refines D-14).
- Required check for Check OpenAPI uses the exact context `check-openapi` (unnamed job, F-57).

D-36: [accepted] **No upgrade cadence rule (supersedes D-20's cadence part; also drops D-21's "majors with priority / hold back mobile updates").** User: "We can not decide that." The `fork-upstream-check.yml` issue notification (D-20, D-33 item 4) stays as information only; when to upgrade is decided case by case. Risk of a stale patch stack (FM-2) is accepted.

D-37: [accepted] **No workflow drift check (supersedes D-22).** `scripts/fork/check-workflows.sh`, the new-workflow keep/disable step and their ACs are dropped (user decision). Risk FM-4 (new upstream workflow auto-enabled or new self-hosted job after a rebase) is accepted; such problems surface in the upgrade draft PR CI (D-27). The `if: ${{ false }}` mechanism for the ML jobs (D-33) remains.

D-38: [accepted] **`check-openapi` is never a required check (supersedes D-34's required-check list and D-21's "required check" mitigation).** Resolves Q-12.
- Ruleset on `main` = D-34 without `check-openapi`: 21 required contexts (upstream's list minus checks of disabled workflows), PR with 0 approvals, linear history, no force-push block, admin bypass.
- FM-3 mitigation (from D-21) now: API changes additive only (Boundary NEVER); `check-openapi` runs on every PR and MUST be green for feature PRs (Definition of Done, D-17); on upgrade draft PRs a red `check-openapi` is reviewed in step 6 — expected if caused by upstream breaking changes (F-58), a stop if caused by fork commits.
- Rationale: user decision ("never required"); matches upstream (F-56, F-58); a required check would block upgrades across upstream breaking changes.

D-39: [accepted] **What setup goes into committed docs (refines D-12, spec §6/§9).**
- Machine-specific fixes (zsh/mise order, Docker memory) are NOT documented in the repo (user: "things this pc needs"); applied locally together (F-63; Docker memory set by the user, `docker info` MemTotal 15.6 GiB).
- `docs/fork/development.md` gets (1) "Per-clone setup" as steps (upstream remote with push DISABLED, fetch tags, `gh repo set-default`, mise setup), and (2) "GitHub repository settings" as a **description of the configured reference state** (active/disabled workflows, ruleset), not as bootstrap steps — so a separate checkout does not re-apply them; re-creation commands only as a clearly labelled appendix.
- History operations (reset `main`, direct push of commit [1], commit [2] via PR, first release) are not documented in the repo; they are executed once after review.
- Per-clone setup done in this clone on 2026-11-29: `upstream` remote (push `DISABLED`, verified push fails), upstream tags fetched (newest stable `v3.4.2`), `gh repo set-default noahzuch/immich`.

D-40: [accepted — implementation review] **`retag_ml` is disabled too; AC-6 scoped to kept workflows.** Derived from F-64 (e), (c): one more one-line `if: ${{ false }}` in `docker.yml`; AC-6 grep limited to `test.yml`/`docker.yml`. Open items needing the user (F-64 a, b, d) are raised before bootstrap.

D-41: [accepted] **Open implementation items resolved by the user.** (a) Issues enabled on the fork (done 2026-11-29 via `gh repo edit --enable-issues`), so `fork-upstream-check.yml` can open issues. (b) `.nessy/config.yml` stays local (nessy's own `.nessy/.gitignore` ignores the folder); the per-brainstorm folder setting applies to this clone only — AC-28 is a local check. (c) ghcr.io package visibility (public vs. `docker login` on the server) is decided by the user at the first release.

D-42: [accepted] **Bootstrap on `v3.4.2` now, without `AGENTS.md` until the v3.5 upgrade.** `CLAUDE.md` keeps `@AGENTS.md`; the import resolves after upgrading to a release that contains the files (F-65). Evaluated: (1) this, (2) temporarily vendoring AGENTS.md into commit [2] (rejected: add/add conflicts at upgrade), (3) wait for v3.5.0 (rejected: blocks feature work). Bootstrap order approved: build [1]/[2] locally and rebase onto `v3.4.2` → force-push `main` = `v3.4.2` + [1] → disable 19 workflows → create ruleset → [2] via PR + squash merge; stop for user OK before the force-push and before the merge.

## Open Questions / Assumptions

Q-1: [accepted assumption — managed by additive-only API rule (D-21) and Check OpenAPI in DoD (D-17)] Custom server changes will not break the official mobile app.
- Current assumption: features are additive (new endpoints/UI), existing API contracts unchanged.
- Impact if wrong: mobile app stops syncing with the private server.

Q-2: [accepted assumption — confirmed at first deployment smoke test (D-19)] The upstream `immich-machine-learning` image of the matching version can be used unchanged alongside the custom server image.
- Current assumption: server↔ML interface is versioned together; using the same upstream release tag as our base is compatible.
- Impact if wrong: ML features (search, faces) break; would need to build ML image in the fork too.

Q-3: [resolved by D-3] Public visibility of the fork is acceptable.
- Current assumption: unresolved — user described it as private; GitHub does not allow a fork of a public repo to be made private (a private copy would require a detached/duplicated repo).
- Impact if wrong: custom features, CLAUDE.md, specs and any server-specific config are publicly visible; never commit secrets or personal server details either way.

Q-4: [closed — not relied upon; Sync fork prevention is documentation + hook only (D-16)] A branch protection rule/ruleset on `main` prevents an accidental "Sync fork" from merging upstream development commits.
- Current assumption: unverified; to be tested with a spike before relying on it.
- Impact if wrong: an accidental click merges unreleased upstream code (incl. DB migrations) into the deployable branch; mitigation falls back to documentation only.

Q-5: [largely resolved by F-62 — final check AC-16 on first release] Publishing a GitHub Release for tag `v3.4.2-custom.1` makes upstream `docker.yml` push `ghcr.io/noahzuch/immich-server:v3.4.2-custom.1` (semver pre-release parsed by metadata-action; `{{major}}` not emitted for pre-releases).
- Current assumption: yes, based on docker/metadata-action semver semantics; unverified in this repo.
- Impact if wrong: release images get unexpected/missing tags; verify with the first real release (dry run) before relying on it.

Q-6: [closed — user: ignore; no verification step planned] With a fork-owned root `CLAUDE.md` importing `@AGENTS.md`, the component `AGENTS.md` files (server/, web/, …) still reach Claude when working in those folders.
- Current assumption: yes — natively on demand, and in any case the root AGENTS.md instructs reading the folder's AGENTS.md; to be verified with `/context` after setup.
- Impact if wrong: component rules (server layering, web patterns, test skills) silently missing; fallback: add thin `.claude/rules/<component>.md` path-scoped rules pointing to them.

Q-7: [closed — docs silent (F-62); mitigated regardless by `gh repo set-default` (D-16) + hook ask] In a fork, `gh pr create` defaults to (or prompts for) the parent repository `immich-app/immich` as base unless `gh repo set-default` is configured.
- Current assumption: yes (recalled gh behaviour, unverified).
- Impact if wrong: none harmful — guardrail is redundant but cheap.

Q-8: [resolved by F-60] Fork procedures (upgrade, release) can be added as mise tasks without editing upstream's `mise.toml` files (e.g. via mise file tasks in a new directory, or a new config file mise discovers in monorepo mode).
- Current assumption: unverified; mise monorepo mode (`experimental_monorepo_root`) may restrict discovery.
- Impact if wrong: fall back to plain scripts under `scripts/fork/` (new files) invoked directly; docs reference scripts instead of mise tasks.

Q-9: [resolved by F-59] `git rebase --onto <new> <old> --exec <cmd>` runs non-interactively (no editor) and lets `<cmd>` amend the just-replayed commit (`git commit --amend --no-edit`) before continuing; on conflict the rebase stops, and after `git rebase --continue` the exec still runs for that commit.
- Current assumption: yes (git docs semantics), unverified here.
- Impact if wrong: the doc instructs per-commit regeneration manually at each stop (use `edit`-style stops), slower but equivalent.

Q-10: [resolved by D-31 — no longer relevant] GitHub's `--generate-notes` for a fork release after an upgrade rebase would list (many) upstream PRs between the old and new base, making auto-notes useless.
- Current assumption: likely; untested. Proposed D-31 avoids relying on it either way.
- Impact if wrong: none (script-built notes work regardless).

Q-11: [resolved by F-61] Claude Code PreToolUse hooks can return an "ask" permission decision (prompting the user) rather than only allow/deny.
- Current assumption: yes (hook output `permissionDecision: "ask"`), unverified here.
- Impact if wrong: the hook hard-blocks `gh pr create` to immich-app; contribute-back PRs are then created by the user manually.

## Review log (Step 8)

Grounded review by a fresh subagent (2026-11-29), findings resolved in spec.md:
- Check 1 completeness: added D-19 smoke test, D-20 cadence, D-21 major priority + mobile hold-back, D-30 no per-deploy file backup + upload caveat, D-9 semver quirk, D-17 screenshot, D-16 contribute-back flow incl. "infra commits never cherry-picked", open-assumptions table (§10, Q-1/2/4–9/11).
- Check 2 consistency: AC-5 now counts 9 active workflows (D-32); AC-17 (was AC-16) greps only executable script lines; upstream-PR hook case changed to "ask" (D-16, D-32, Q-11); ML job disabled via `if: false`, AC-6 relies on drift checker ignoring such jobs; mirror skip moved to a release-event AC-9 (F-32); Context F-44 nuance restored; §3 churn claim narrowed to measured runner regions.
- Check 3 groundedness: previously unsupported additions (`--dry-run`, hook on `push --tags`, required checks list, weekly/dedup schedule, gitignore entries, open-PR listing, bootstrap order) recorded as D-32 (proposed, pending user confirmation); "only place upstream is contacted" reworded to F-52; Q-6 resolution moved to `/context` check.
- Check 4: pass.
- Check 5 testability: tightened DoDs of AC-2, 6, 8/9, 15, 18, 19, 20, 21, 22, 24.
- Check 6 notation: AC-14, 21, 22 recast into EARS When/If forms.

Second review (2026-11-29), 13 findings resolved: F1 conventional draft-PR title (D-35); F2 close PR before swap (D-35); F3 conventional infra subjects + bootstrap exception (D-35), AC-2 strips ` (#N)`; F4 exact check contexts incl. `check-openapi` (F-57); F5 DoD CI checks in §6; F6 AC-2 wording; F7 AC-18 placeholder grep; F8 citation D-27; F9 AC-12 cron + dispatch base override; F10 bypass-actor command; F11 AC-31 per-commit check (AC-20 step-2 report remains an observation by design); F12 new-workflow keep/disable step + AC-7 listing; F13 deploy-instruction content + release procedure in CLAUDE.md list.

Q-12: [resolved by D-38] Make `check-openapi` NOT a required check (like upstream, F-58), keeping it in the feature-PR Definition of Done (must be green) and reviewing a red result on upgrade draft PRs (expected if caused by upstream breaking changes).
- Current state: D-34 still lists it as required; pending user confirmation to supersede.
- Impact if kept required: upgrade draft PRs across upstream breaking changes can never be fully green (blocks D-27 swap condition).

## Rejected Approaches
<!-- <Approach name>: <why rejected, what would have to change to reconsider> -->
- Pure upstream-mirror `main` with Sync fork: mirrors upstream development commits rather than releases (F-15); reconsider only if we start tracking upstream `main` instead of releases.
- Merging release tags into `main`: valid and standard (F-18) but user prefers a clean rebased patch stack (F-21); reconsider if the patch stack grows so large that rebasing becomes painful or other collaborators start building on `main`.
- Per-version immutable `release/vX.Y.Z` branches: tags already preserve history; reconsider if force-pushing `main` becomes a problem.
- Re-stamping custom migrations on rebase: impossible once executed (F-24 "missing migration" error).
- Private detached repository: user is fine with public (D-3).
- `pre-upgrade/<tag>` safety tag before upgrade swap: user declined (D-28); reconsider if a lost untagged `main` state ever hurts.
- Trailing `chore(fork): regenerate` commit per upgrade: leaves feature commits with stale generated code (D-25).
- Upgrade as one bash script with `--continue`: brittle resume logic (D-23).
- Own `fork-*` CI workflows / generator script / broad patching of upstream workflows: see D-6.
