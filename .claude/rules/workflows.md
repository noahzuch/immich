---
paths: [".github/workflows/**"]
---

# GitHub workflows: ASK FIRST

Upstream changes its workflows several times a week; the fork rebases onto them on every upgrade.

- Ask the user before changing any workflow file.
- Edits to upstream workflows stay minimal (exact lines only) and land as separate
  `chore(fork): …` commits, like the existing `chore(fork): CI adjustments`.
- Never enable a workflow that is disabled in the repository settings, and never remove an
  `if: ${{ false }}` that disables a job.
- Fork-owned workflows (e.g. `fork-upstream-check.yml`) follow the conventions of the existing
  ones: top-level `permissions: {}`, minimal job permissions, pinned action SHAs,
  `persist-credentials: false`, inputs passed via `env:`.
