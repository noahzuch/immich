# Process friction — "All photos" (writing-plans → subagent-driven-development)

Friction in the skill process and between agents. Format: `- [Phase/Task N] <friction> → <effect / what was done>`.

- [Planning] The spec dir contains `spec.html` (65 KB) + `decisions.md` (66 KB); the planning skill assumes `spec.md`. Reading both in full was needed because AC DoDs reference decisions (e.g. D-48 key naming). → Plan references both files explicitly.
- [Planning] Skill's "Execution Handoff" asks the user to choose Subagent vs Inline; the user had already decided in the prompt → question skipped.
- [Planning] User asked mid-run for a feature branch; plan header written afterwards includes branch `feat/all-photos`.
- [Task 1] Fresh clone had no node_modules and no built workspace packages; unit tests fail on '@immich/plugin-sdk' → ran 'mise //server:install' and 'pnpm --filter @immich/sdk --filter @immich/plugin-sdk --filter @immich/plugin-core build', then 'server/node_modules/.bin/vitest --config test/vitest.config.mjs run' (plain 'npx vitest' does not work).
