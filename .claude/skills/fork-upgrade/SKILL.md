---
name: fork-upgrade
description: Upgrade the noahzuch/immich fork to a newer upstream immich release by rebasing the patch stack. Use when the user asks to upgrade the fork, adopt a new upstream release, or act on an "Upstream release … available" issue.
---

# Fork upgrade

The procedure lives in `docs/fork/upgrading.md`. It is the source of truth; this skill only makes
you follow it with checkpoints.

1. Read `docs/fork/upgrading.md` completely before doing anything.
2. Execute it step by step, in order, exactly as written. Do not skip, merge or reorder steps.
3. Stop after each step: report what you did, what you found (command results, release notes,
   conflicts, CI status) and what the next step will do. Then wait for the user to confirm before
   continuing.
4. Never choose the upgrade target yourself, and never run the swap push to `main` without the
   user's explicit approval in that same step.
5. If anything differs from what the doc expects (dirty tree, failed command, unexpected conflict,
   red check caused by fork commits), stop, report and wait for the user. Do not improvise around
   it.
