# Development

## Per-clone setup

Every new clone of the fork needs these steps once.

1. Add upstream as a fetch-only remote and fetch its release tags. They land in the local tag
   namespace; never push them.

   ```bash
   git remote add upstream https://github.com/immich-app/immich.git
   git remote set-url --push upstream DISABLED
   git fetch upstream --tags
   ```

2. Make `gh` default to the fork, so `gh pr create` never targets immich-app/immich by accident:

   ```bash
   gh repo set-default noahzuch/immich
   ```

3. Install the toolchain and dependencies the upstream way (see `docs/docs/developer/setup.md`):

   ```bash
   mise trust
   mise install
   mise x -- pnpm i
   ```

## Development environment

- `mise dev` starts the Docker stack with hot reload (server, web, ML, Postgres on `:5432`, Redis).
- Tests, lint and codegen run on the host through mise: `mise //<dir>:<task>`, root tasks as
  `mise //:<task>`. `mise tasks ls --all` lists them.
- `mise //server:build` builds the Rust addon first; codegen (`mise //:open-api`, `mise //:sql`)
  needs a built server and the dev Postgres running.
- Make sure mise's pinned tools take precedence on your `PATH` (for example over nvm).

## Daily workflow

1. Bigger features: nessy brainstorm → plan. Specs go to `docs/nessy/specs/YYYY-MM-DD_<topic>/`.
   The spec decides the feature style: isolated (fork-only) or integrated (possibly upstreamable).
2. Branch `feat/<topic>` or `fix/<topic>` from `main`. WIP commits are fine.
3. Meet the Definition of Done locally.
4. Open a PR against `noahzuch/immich` `main` with a conventional-commit title whose scope names
   the feature, e.g. `feat(timeline): include shared albums`.
5. CI and review.
6. Squash merge: one commit per feature on `main`.

## Definition of Done

- Per touched component: `mise //server:checklist`, `mise //web:checklist` and `mise //web:check`
  pass; `mise //server:format-fix` / `mise //web:format-fix` leave no changes.
- New code has tests at the tier `AGENTS.md` prescribes (service → unit, query → medium,
  endpoint → controller spec, web component → unit/page spec).
- API change: `mise //:open-api` and `mise //:sql` run, results committed. Changes are additive only.
- New UI strings: keys in `i18n/en.json` and `i18n/de.json`, then `mise //:i18n:format-fix`.
- UI feature: verified in the running `mise dev` stack; screenshot or description in the PR.
- User-visible feature: feature list in [README.md](README.md) updated.
- PR: conventional-commit title, what/why/how-tested description, green CI including `check-openapi`
  and the mobile Dart client checks. Full e2e runs are left to CI.

## GitHub repository settings

This section describes how `noahzuch/immich` is configured on GitHub. It is the reference state,
not a list of steps: the settings already exist and live outside the code, so a new clone does not
apply anything here.

### Workflows

9 workflows are active:

- Test
- Check OpenAPI
- Docker
- Migration Order
- CodeQL
- Zizmor
- PR Conventional Commit
- Cache Cleanup
- Fork Upstream Check (`fork-upstream-check.yml`, fork-owned; opens an issue when a newer stable
  upstream release exists, which is why issues are enabled on the repository)

19 workflows are disabled in the repository settings, because they need upstream secrets or
self-hosted runners, or would act against the fork (Auto-close PRs closes LLM-assisted PRs):

- Build Mobile
- Static Code Analysis
- Update F-Droid Repo
- Prepare new release
- Draft new release
- Merge translations
- CLI Build
- Update Immich SDK
- Docs build
- Docs deploy
- Docs destroy
- Weblate checks
- Auto-close PRs
- Close likely duplicates
- Pull Request Labeler
- PR Label Validation
- Preview label
- Fix formatting
- Backport

Jobs inside active workflows that need upstream infrastructure are disabled in code by the
`chore(fork): CI adjustments` commit (`if: ${{ false }}`).

### Ruleset on `main`

- A pull request is required, with 0 approvals; merges are squash merges.
- Linear history is required.
- No force-push (non-fast-forward) block. The repository admin role is a bypass actor, so the
  upgrade swap (`git push --force-with-lease … :main`) works.
- `check-openapi` is deliberately **not** required (like upstream). It still runs on every PR and
  must be green for feature PRs.
- 21 required status check contexts:
  - `Test & Lint Server`
  - `Medium Tests (Server)`
  - `SQL Schema Checks`
  - `Test Web`
  - `Lint Web`
  - `OpenAPI Clients`
  - `Unit Test CLI`
  - `Unit Test CLI (Windows)`
  - `Unit Test ML`
  - `Unit Test Mobile`
  - `ShellCheck`
  - `End-to-End Lint`
  - `End-to-End Tests Success`
  - `Docker Build & Push Server Success`
  - `Docker Build & Push ML Success`
  - `Verify migration ORDER`
  - `CodeQL`
  - `Analyze (python)`
  - `Analyze (javascript)`
  - `Validate PR Title (conventional commit) / validate-pr-title`
  - `Zizmor / zizmor`

Inspect the current state with:

```bash
gh workflow list --all -R noahzuch/immich
gh api repos/noahzuch/immich/rules/branches/main
```

### Appendix: to re-create these settings if they are ever lost

Only needed if the repository settings were lost or reset. Do not run this on a working setup.

```bash
gh repo edit noahzuch/immich --enable-issues

for wf in "Build Mobile" "Static Code Analysis" "Update F-Droid Repo" "Prepare new release" \
  "Draft new release" "Merge translations" "CLI Build" "Update Immich SDK" "Docs build" \
  "Docs deploy" "Docs destroy" "Weblate checks" "Auto-close PRs" "Close likely duplicates" \
  "Pull Request Labeler" "PR Label Validation" "Preview label" "Fix formatting" "Backport"; do
  gh workflow disable "$wf" -R noahzuch/immich
done

gh api -X POST repos/noahzuch/immich/rulesets --input - <<'JSON'
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }],
  "rules": [
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"]
      }
    },
    { "type": "required_linear_history" },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
          { "context": "Test & Lint Server" },
          { "context": "Medium Tests (Server)" },
          { "context": "SQL Schema Checks" },
          { "context": "Test Web" },
          { "context": "Lint Web" },
          { "context": "OpenAPI Clients" },
          { "context": "Unit Test CLI" },
          { "context": "Unit Test CLI (Windows)" },
          { "context": "Unit Test ML" },
          { "context": "Unit Test Mobile" },
          { "context": "ShellCheck" },
          { "context": "End-to-End Lint" },
          { "context": "End-to-End Tests Success" },
          { "context": "Docker Build & Push Server Success" },
          { "context": "Docker Build & Push ML Success" },
          { "context": "Verify migration ORDER" },
          { "context": "CodeQL" },
          { "context": "Analyze (python)" },
          { "context": "Analyze (javascript)" },
          { "context": "Validate PR Title (conventional commit) / validate-pr-title" },
          { "context": "Zizmor / zizmor" }
        ]
      }
    }
  ]
}
JSON
```

`actor_id: 5` is GitHub's built-in repository admin role.
