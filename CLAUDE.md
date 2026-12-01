@AGENTS.md

# CLAUDE.md — noahzuch/immich fork

This repository is `noahzuch/immich`, a long-lived personal fork of immich-app/immich. It carries a
small stack of custom server and web features on top of upstream release tags. Fork docs:
`docs/fork/README.md`.

## Fork overrides

These rules take precedence over `AGENTS.md` (root and component files) wherever they conflict.

- **Patch stack, rebase model.** `main` = an upstream release tag + `chore(fork): CI adjustments`
  + `chore(fork): tooling & docs` + one squash commit per feature. Upstream is adopted only by
  rebasing onto a newer release tag (`docs/fork/upgrading.md`), never by merging upstream `main`.
- **Never** use the GitHub "Sync fork" button or `gh repo sync`. **Never** run `git push --tags`
  (it would copy all upstream tags into the fork; push only a specific tag) or `git push --force`
  without lease; only `--force-with-lease` is allowed, and only in the documented upgrade swap.
  The `upstream` remote is fetch-only.
- **No database changes without asking.** No changes under `server/src/schema` and no new
  migrations without asking the user first (D-5).
- **API changes are additive only.** Never change or remove an existing endpoint, field or enum
  value the official mobile app may use; `check-openapi` must stay green on feature PRs.
- **i18n: English and German.** New UI string keys go into `i18n/en.json` **and** `i18n/de.json`
  in the same commit, then `mise //:i18n:format-fix`. This replaces the upstream rule "only edit
  `i18n/en.json`".
- **No secrets** or credentials, and no personal data, real `.env` values or server configuration
  in commits. Deployment config lives on the server only.
- **Upstream contribution rules apply only upstream.** The AGENTS.md rules about LLM-generated PRs,
  generating PR titles/descriptions, feature freezes and `good first issue` apply only to PRs sent
  to immich-app/immich. In this fork, Claude co-develops features and may write commit messages and
  PR texts for PRs against `noahzuch/immich`. A PR towards immich-app/immich happens only in the
  contribute-back flow with explicit user approval (branch `contrib/<topic>` from `upstream/main`,
  cherry-pick the feature commit only, never the `chore(fork):` commits).
- **Feature style is decided per feature** in its own spec: fork-only features stay isolated (new
  files, new routes reusing upstream components, minimal wiring edits); possibly-upstreamable
  features are built the upstream way inside upstream code (D-13). Ask if it is not decided.
- **Commits and PRs.** Feature branches `feat/<topic>` / `fix/<topic>` with any WIP commits, PR
  against `noahzuch/immich` `main`, squash merge into one commit per feature. PR titles are
  conventional commits whose scope names the feature (`feat(timeline): …`). Fork infrastructure
  (tooling, docs, CI adjustments) uses `chore(fork): …`. Never bump `package.json` versions.
- Never hand-edit generated files (enforced by `.claude/hooks/guard.sh`); regenerate them.

## Daily workflow

1. Bigger features: nessy brainstorm → plan (specs in `docs/nessy/specs/YYYY-MM-DD_<topic>/`).
2. Branch `feat/<topic>` or `fix/<topic>` from `main`.
3. Implement, then meet the Definition of Done locally.
4. PR against `noahzuch/immich` `main`; CI and user review; squash merge.

## Definition of Done

- Per touched component: `mise //server:checklist`, `mise //web:checklist` and `mise //web:check`
  pass, and `mise //server:format-fix` / `mise //web:format-fix` leave no changes.
- New code has tests at the tier AGENTS.md prescribes.
- API change: `mise //:open-api` and `mise //:sql` run and the results committed.
- New strings: `en.json` + `de.json`, then `mise //:i18n:format-fix`.
- UI feature: verified in the running `mise dev` stack; screenshot or description in the PR.
- User-visible feature: feature list in `docs/fork/README.md` updated.
- PR has a conventional-commit title, a what/why/how-tested description and green CI, including
  `check-openapi` and the mobile Dart client checks. Full e2e runs are left to CI.

## Release and upgrade

- **Release:** the user runs `mise //:fork:release` (tags `<upstream-base>-custom.<n>`, publishes
  the GitHub Release, waits for the image). You may run `mise //:fork:release --dry-run`. Details:
  `docs/fork/releasing.md`.
- **Upgrade to a new upstream release:** use the `fork-upgrade` skill, which executes
  `docs/fork/upgrading.md` step by step with a stop after each step.

## Fork docs

- `docs/fork/README.md` — what the fork is, features, rules
- `docs/fork/development.md` — per-clone setup, daily workflow, Definition of Done, GitHub settings
- `docs/fork/upgrading.md` — upgrade procedure
- `docs/fork/releasing.md` — release, deployment, backup, rollback
- `docs/nessy/specs/2026-11-29_fork-setup/` — design and decision journal of this setup
