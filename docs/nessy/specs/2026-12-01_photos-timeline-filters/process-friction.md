# Process friction — "All photos" (writing-plans → subagent-driven-development)

Friction in the skill process and between agents. Format: `- [Phase/Task N] <friction> → <effect / what was done>`.

- [Planning] The spec dir contains `spec.html` (65 KB) + `decisions.md` (66 KB); the planning skill assumes `spec.md`. Reading both in full was needed because AC DoDs reference decisions (e.g. D-48 key naming). → Plan references both files explicitly.
- [Planning] Skill's "Execution Handoff" asks the user to choose Subagent vs Inline; the user had already decided in the prompt → question skipped.
- [Planning] User asked mid-run for a feature branch; plan header written afterwards includes branch `feat/all-photos`.
- [Task 1] Fresh clone had no node_modules and no built workspace packages; unit tests fail on '@immich/plugin-sdk' → ran 'mise //server:install' and 'pnpm --filter @immich/sdk --filter @immich/plugin-sdk --filter @immich/plugin-core build', then 'server/node_modules/.bin/vitest --config test/vitest.config.mjs run' (plain 'npx vitest' does not work).
- [Task 1] Implementer wrote tests after the implementation and demonstrated RED by stashing src changes — TDD order not followed although the brief prescribed RED first. → Accepted (evidence equivalent), noted for later dispatches.
- [Task 2] AC-21 initially BLOCKED (3.2x); controller sent the same implementer back with methodology (ANALYZE, bigger seed) + query-shape hint instead of escalating immediately → resolved in one round (1.14x). The plan's 'STOP and ask' instruction was interpreted as 'ask only after query-only options are exhausted'.
- [Task 3/4] Task 3 implementer ran check/format/test but not `mise //web:lint` (the plan step only listed check + format-fix); lint errors surfaced one task later. → Added lint to the implementer instructions; separate fix dispatch.
- [Task 4] Plan said 'take container.parentElement (the thumbnail cell)' for hover tracking — wrong by one level (that is the pointer-transparent overlay root). Implementer followed the plan literally; the task reviewer caught that the tooltip could never open. Untested-by-design ('verified later in Playwright') hid the bug. → Fix round with a unit test for hover.
- [Task 5] Commit attribution conflict: the implementer instructions say "Co-Authored-By: Claude Opus 5.5", the subagent's own harness reminder said its model (Sonnet 5.5); the subagent followed its harness. → Accepted (attribution of the actual authoring model is more accurate); mixed trailers on the branch, squash merge resolves it.
- [Task 5] TDD again not strictly test-first (spec + component written together). Two of five implementers so far deviated despite explicit "strict TDD" in the instructions.
