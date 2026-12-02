# "All photos" timeline (album filter, album labels, shared assets) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use nessy:subagent-driven-development (recommended) or nessy:executing-plans to implement this plan task-by-task. Acceptance criteria and Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fork web page `/all-photos` (entry: first section on Explore) showing every asset the user can access, with an album filter, album label chips, owner-name badges and URL-held view state, backed by additive optional parameters on the upstream time-bucket endpoints.

**Architecture:** Server: four optional query params on `GET /timeline/buckets` + `GET /timeline/bucket` (`albumIds`, `isNotInAlbum`, `withSharedAlbums`, `withAlbumIds`) implemented upstream-style inside `time-bucket.dto.ts`, `timeline.service.ts`, `asset.repository.ts`. Web: new fork files under `web/src/lib/components/all-photos/` and `web/src/routes/(user)/all-photos/` plug into upstream's `<Timeline>` (`options`, `albumUsers`, `customThumbnailLayout`, `empty`), plus thin wiring edits in the Explore route, `route.ts` and the timeline-month mapping.

**Tech Stack:** no new dependencies (NestJS + Kysely + zod on the server; SvelteKit 5 runes, `@immich/ui`, TanStack Query on the web).

**Spec:** `docs/nessy/specs/2026-12-01_photos-timeline-filters/spec.html` (read as HTML; source of all ACs) and `decisions.md` (same folder; check there first on ambiguity).

## Global Constraints

- Branch `feat/all-photos` (already created). WIP commits per task are fine; the PR is squash-merged as `feat(all-photos): …`. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never bump `package.json` versions.
- API changes additive only: never change or remove an existing endpoint, field, enum value or default. New parameters are optional and default-off; the new response field `albumIds` is optional and only present when `withAlbumIds=true`.
- No changes under `server/src/schema`, no migrations, no new DB index — ASK FIRST.
- Never hand-edit generated files (`open-api/immich-openapi-specs.json`, `packages/sdk/**`, `server/src/queries/*.sql`); regenerate with `mise //:open-api` and `mise //:sql`.
- Modified upstream files are limited to: `server/src/dtos/time-bucket.dto.ts`, `server/src/services/timeline.service.ts`, `server/src/repositories/asset.repository.ts`, `web/src/lib/route.ts`, `web/src/lib/managers/timeline-manager/timeline-month.svelte.ts`, `web/src/lib/managers/timeline-manager/types.ts`, `web/src/routes/(user)/explore/+page.svelte`, `web/src/routes/(user)/explore/+page.ts`, plus generated files, `i18n/en.json`, `i18n/de.json`, `docs/`, `server/test/`, `web/test/`. Any other upstream file (e.g. `server/src/utils/database.ts`, `navigation.ts`, `Thumbnail.svelte`, `Timeline.svelte`, `Month.svelte`, `AssetLayout.svelte`, the Photos page) → ASK FIRST. Web upstream call sites ≈ ≤ 5 lines each.
- NEVER edit the upstream Photos page, `Thumbnail.svelte`, `<Timeline>`, `Month.svelte` or `AssetLayout.svelte`.
- NEVER return album ids, album names or assets the requesting user cannot access (not owner, not album member, not partner; deleted albums; shared-link-only access; others' archived/hidden/locked assets).
- NEVER issue API requests per thumbnail.
- New UI strings go into `i18n/en.json` **and** `i18n/de.json` in the same commit, then `mise //:i18n:format-fix`.
- Code composed after an upstream original carries a comment naming the source file (selection bar → `routes/(user)/photos/[[assetId=id]]/+page.svelte`; Explore row → "Recently added" row in `routes/(user)/explore/+page.svelte`).
- Mockups in the spec are wireframes: build from upstream components and Tailwind classes; the only new styling is the album chip pill.
- No view state in `localStorage`, `sessionStorage` or user preferences.
- Album ownership model (verified in code): the album owner is an `album_user` row with `role = 'owner'`; there is no `album.ownerId` column. "Album the user can see" (owned or shared-with-me) = non-deleted album with an `album_user` row for the user = exactly what `inSharedAlbum(userId, 'asset.id')` in `server/src/utils/database.ts` checks.

**Global Guidelines:**

- `CLAUDE.md` (repo root; fork overrides, Definition of Done)
- `web/AGENTS.md` (web rules, test tiers, fixtures)
- `docs/fork/README.md`, `docs/fork/development.md`
- Friction logs (write while implementing, append-only, one bullet per item with task number):
  - `docs/nessy/specs/2026-12-01_photos-timeline-filters/spec-friction.md` — places where the spec/decisions do not match the code or cannot be implemented as written, and how it was resolved.
  - `docs/nessy/specs/2026-12-01_photos-timeline-filters/process-friction.md` — friction in the skill process / between agents (unclear briefs, review loops, tooling problems).

---

## File Structure

| File | Status | Responsibility |
| --- | --- | --- |
| `server/src/dtos/time-bucket.dto.ts` | modify | 4 optional query params, optional `albumIds` response array |
| `server/src/services/timeline.service.ts` | modify | `AlbumRead` check for `albumIds`, scope check for `withSharedAlbums`, pass options |
| `server/src/repositories/asset.repository.ts` | modify | filters + enrichment in `getTimeBuckets` / `getTimeBucket`, extra `@GenerateSql` variants |
| `server/src/services/timeline.service.spec.ts` | modify (additions only) | unit tests access checks / option passing |
| `server/test/medium/specs/services/timeline.service.spec.ts` | modify (additions only) | real-DB semantics tests |
| `web/src/lib/managers/timeline-manager/types.ts` | modify (1 line) | `albumIds?: string[]` on `TimelineAsset` |
| `web/src/lib/managers/timeline-manager/timeline-month.svelte.ts` | modify (~3 lines) | map `bucketAssets.albumIds` |
| `web/src/lib/route.ts` | modify (1 line) | `Route.allPhotos()` |
| `web/src/lib/components/all-photos/all-photos-state.ts` (+ `.spec.ts`) | new | URL keys, parse/serialize, timeline options, filter match |
| `web/src/lib/components/all-photos/album-labels.ts` (+ `.spec.ts`) | new | chip computation, order, bottom offset |
| `web/src/lib/components/all-photos/AlbumLabels.svelte` (+ `AlbumLabels.spec.ts`) | new | chip overlay + hover tooltip |
| `web/src/lib/components/all-photos/AllPhotosFilterModal.svelte` (+ `AllPhotosFilterModal.spec.ts`) | new | filter dialog |
| `web/src/lib/components/all-photos/owner-users.ts` | new | cached `getUser` query + owner-id collection |
| `web/src/lib/components/all-photos/all-photos-preview.ts` | new | Explore preload (12 newest assets) |
| `web/src/lib/components/all-photos/AllPhotosExploreSection.svelte` | new | Explore section markup |
| `web/src/routes/(user)/all-photos/[[photos=photos]]/[[assetId=id]]/+page.svelte`, `+page.ts`, `page.spec.ts` | new | the page |
| `web/src/routes/(user)/explore/+page.svelte`, `+page.ts` | modify (≤ 3 lines each) | section tag, preload |
| `web/test/common/data.ts`, `web/test/common/handlers.ts` | modify | mock support for new params, `getUser` handler |
| `web/test/medium/specs/all-photos/explore-section.spec.ts`, `all-photos.spec.ts` | new | Playwright medium tests |
| `i18n/en.json`, `i18n/de.json` | modify | 6 new keys |
| `docs/fork/README.md`, `docs/fork/upgrading.md` | modify | feature line, upgrade comparison step |

---

### Task 1: Server — scope and album filters (`albumIds`, `isNotInAlbum`, `withSharedAlbums`)

**Files:**
- `server/src/dtos/time-bucket.dto.ts`
- `server/src/services/timeline.service.ts`
- `server/src/repositories/asset.repository.ts`
- `server/src/services/timeline.service.spec.ts` (additions only)
- `server/test/medium/specs/services/timeline.service.spec.ts` (additions only)

**Guidelines:** `CLAUDE.md`; spec sections 3 and 6 ("Server API (additive)"); decisions D-4, D-5, D-13, D-37c, D-47.

**Interfaces:**
- Consumes: `inSharedAlbum(userId, 'asset.id')` from `src/utils/database.ts` (exported, unchanged); `queryParamArray` from `src/validation.ts`; `anyUuid`, `asUuid` already imported in `asset.repository.ts`.
- Produces:
  - `TimeBucketDto` / `TimeBucketAssetDto` gain `albumIds?: string[]`, `isNotInAlbum?: boolean`, `withSharedAlbums?: boolean` (Task 2 adds `withAlbumIds`).
  - `AssetBuilderOptions` (in `asset.repository.ts`) gains `albumIds?: string[]; isNotInAlbum?: boolean; withSharedAlbums?: boolean;`.
  - Semantics: scope = `ownerId ∈ userIds` OR (`withSharedAlbums` and `inSharedAlbum(me)`); then, if `albumIds` and/or `isNotInAlbum` is set, asset must satisfy `inAnyOf(albumIds)` OR `not inSharedAlbum(me)` (union).

**Acceptance criteria / Tests:**

Unit (`timeline.service.spec.ts`, using `mocks.access.album.checkOwnerAccess` / `checkSharedAlbumAccess` like the existing album test):
- [ ] AC-14a: Given album access mocks granting `album-1` and `album-2`, when `getTimeBuckets(authStub.admin, { albumIds: ['album-1','album-2'] })`, then `getTimeBuckets` on the repository is called with `{ albumIds: ['album-1','album-2'], userIds: [authStub.admin.user.id] }` (owner scope is kept — unlike upstream `albumId`).
- [ ] AC-14b: Given access granted only for `album-1`, when `getTimeBucket(auth, { timeBucket: 'bucket', albumIds: ['album-1','album-2'] })`, then it rejects with `BadRequestException` and the repository is not called.
- [ ] Given `{ withSharedAlbums: true, withPartners: true }`, when `getTimeBuckets`, then the repository receives `withSharedAlbums: true` and `visibility: AssetVisibility.Timeline`.
- [ ] Given `{ withSharedAlbums: true, visibility: AssetVisibility.Archive }` (or `isFavorite: true`, or `isTrashed: true`), when `getTimeBuckets`, then it rejects with `BadRequestException` (same message as the partner rule).
- [ ] Given `{ isNotInAlbum: true }`, then the repository receives `isNotInAlbum: true` and no access check for albums is made.

Medium (`test/medium/specs/services/timeline.service.spec.ts`, new `describe('all photos filters', …)` block; seed with `ctx.newUser`, `ctx.newAsset`, `ctx.newExif`, `ctx.newAlbum({ ownerId, deletedAt? }, assetIds)`, `ctx.newAlbumUser`, `ctx.newPartner`; for `getTimeBucket` parse the returned JSON string and assert on `id`):
- [ ] AC-13 OR: Given own assets a1 in album A, a2 in album B, a3 in no album, when `getTimeBucket(auth, { timeBucket, albumIds: [A, B] })`, then ids = {a1, a2}; same set from `getTimeBuckets` counts.
- [ ] AC-13 scope narrowing: Given album S owned by other user O, shared with me (`album_user` editor), containing O's asset o1 and my asset a1, when `albumIds: [S]` without `withSharedAlbums`, then ids = {a1}; with `withSharedAlbums: true` (and `withPartners: true`) ids = {a1, o1}.
- [ ] AC-13 DTO normalisation: `TimeBucketDto.schema.parse({ albumIds: '<uuid>' })` yields `albumIds: ['<uuid>']`; `parse({ albumIds: ['<u1>','<u2>'] })` yields both (unit-level test may live in the unit spec; put it next to the AC-14 tests).
- [ ] AC-15: Given my assets: n1 in my album, n2 only in an album shared with me, n3 only in a deleted album of mine (`deletedAt` set), n4 only in another user's album I am not a member of (asset added via `ctx.newAlbumAsset`), n5 in no album, when `isNotInAlbum: true`, then ids = {n3, n4, n5}.
- [ ] AC-16: Given the AC-15 data plus my album A containing n1, when `{ albumIds: [A], isNotInAlbum: true }`, then ids = {n1, n3, n4, n5}.
- [ ] AC-17: Given other user O with assets: s1 in album shared with me (member), s2 in O's album not shared with me, s3 in a deleted album shared with me, s4 in an album that only has a shared link (`ctx.newSharedLink` or no `album_user` row for me), s5/s6/s7 in the shared album but with visibility `archive` / `hidden` / `locked`, when `getTimeBucket(auth, { timeBucket, withSharedAlbums: true, withPartners: true })`, then ids contain s1 and none of s2..s7; without `withSharedAlbums` s1 is absent.
- [ ] AC-20: all pre-existing tests in both spec files pass unmodified; `git diff main -- server/test/medium/specs/services/timeline.service.spec.ts server/src/services/timeline.service.spec.ts` shows only added lines.

**Implementation steps:**

- [ ] Step 1 — DTO: in `time-bucket.dto.ts`, import `queryParamArray` from `src/validation.js` and add to `TimeBucketQueryBaseSchema` (place after `withCoordinates`):
  ```ts
  albumIds: queryParamArray(z.uuidv4())
    .optional()
    .describe('Filter assets that are in any of these albums (OR). Requires album read access for each ID'),
  isNotInAlbum: stringToBool
    .optional()
    .describe('Filter assets that are in no album the user owns or that is shared with the user. Combined with albumIds the result is the union'),
  withSharedAlbums: stringToBool.optional().describe('Include assets from albums shared with the user'),
  ```
- [ ] Step 2 — Repository options: add `albumIds?: string[]; isNotInAlbum?: boolean; withSharedAlbums?: boolean;` to `AssetBuilderOptions`.
- [ ] Step 3 — Write the failing unit tests (AC-14a/b, shared-scope checks, DTO normalisation) in `timeline.service.spec.ts`; run `cd server && pnpm vitest run src/services/timeline.service.spec.ts` → new tests fail.
- [ ] Step 4 — Service `timeBucketChecks`: after the existing `albumId` block, add
  ```ts
  if (dto.albumIds?.length) {
    await this.requireAccess({ auth, permission: Permission.AlbumRead, ids: dto.albumIds });
  }
  ```
  and extend `includesOtherUsers` with `|| dto.withSharedAlbums`. `albumIds` must NOT skip `dto.userId ||= auth.user.id` (scope stays own + partners). `buildTimeBucketOptions` already spreads the remaining options; verify `albumIds`/`isNotInAlbum`/`withSharedAlbums` pass through.
- [ ] Step 5 — Run unit tests → pass.
- [ ] Step 6 — Write the failing medium tests (AC-13, AC-15, AC-16, AC-17); run `mise //server:test-medium -- test/medium/specs/services/timeline.service.spec.ts` (if the task forwards args differently, run `cd server && pnpm vitest --config test/vitest.config.medium.mjs run test/medium/specs/services/timeline.service.spec.ts`; check `server/mise.toml` for the exact command) → fail.
- [ ] Step 7 — Repository: add a module-private helper near the top of `asset.repository.ts` (do not edit `database.ts`):
  ```ts
  // fork(all-photos): album filter of the All-photos timeline — in any of `albumIds` OR in no album visible to the user
  const withAlbumFilter = <O>(qb: SelectQueryBuilder<DB, 'asset', O>, options: TimeBucketOptions, userId: string) =>
    qb.where((eb) => {
      const branches: Expression<SqlBool>[] = [];
      if (options.albumIds?.length) {
        branches.push(
          eb.exists(
            eb
              .selectFrom('album_asset')
              .whereRef('album_asset.assetId', '=', 'asset.id')
              .where('album_asset.albumId', '=', anyUuid(options.albumIds)),
          ),
        );
      }
      if (options.isNotInAlbum) {
        branches.push(eb.not(inSharedAlbum(userId, 'asset.id')));
      }
      return eb.or(branches);
    });
  ```
  In both `getTimeBuckets` and `getTimeBucket`: (a) apply `.$if(!!options.albumIds?.length || !!options.isNotInAlbum, (qb) => withAlbumFilter(qb, options, auth.user.id))`; (b) change the `userIds` scope predicate to
  `return options.personId || options.withSharedAlbums ? eb.or([isOwner, inSharedAlbum(auth.user.id, 'asset.id')]) : isOwner;`
  Keep upstream behaviour identical when the new options are absent. Add missing imports (`Expression`, `SqlBool`, `SelectQueryBuilder` from `kysely` if not yet imported).
- [ ] Step 8 — Add a second `@GenerateSql` entry to both methods so the new branches appear in the generated SQL, e.g. for `getTimeBucket`:
  `@GenerateSql({ params: [DummyValue.TIME_BUCKET, { withStacked: true }, { user: { id: DummyValue.UUID } }] }, { name: 'all photos', params: [DummyValue.TIME_BUCKET, { withStacked: true, withSharedAlbums: true, userIds: [DummyValue.UUID], albumIds: [DummyValue.UUID], isNotInAlbum: true }, { user: { id: DummyValue.UUID } }] })` (check `GenerateSqlQueries` in `src/decorators.ts` for the exact shape; mirror for `getTimeBuckets`).
- [ ] Step 9 — Run medium + unit tests → all pass (old and new).
- [ ] Step 10 — `mise //server:format-fix`, `mise //server:lint`, `mise //server:check`; commit `feat(all-photos): timeline album filter and shared-album scope (server)`.

---

### Task 2: Server — `withAlbumIds` enrichment, generated files, performance check

**Files:**
- `server/src/dtos/time-bucket.dto.ts`, `server/src/services/timeline.service.ts` (only if needed), `server/src/repositories/asset.repository.ts`
- `server/test/medium/specs/services/timeline.service.spec.ts` (additions only)
- generated: `open-api/immich-openapi-specs.json`, `packages/sdk/**`, `server/src/queries/asset.repository.sql`
- `docs/nessy/specs/2026-12-01_photos-timeline-filters/spec-friction.md` (performance result)

**Guidelines:** spec sections 5 and 6, AC-18, AC-19, AC-21; decisions D-6, D-47, D-49.

**Interfaces:**
- Consumes: Task 1 DTO/options.
- Produces:
  - Request param `withAlbumIds?: boolean` on both DTOs.
  - Response `TimeBucketAssetResponseDto.albumIds?: string[][]` — per asset (same index as `id`), ids of non-deleted albums the user has an `album_user` row for; `[]` for an asset in no visible album; field absent when `withAlbumIds` is not true.
  - Regenerated SDK: `getTimeBuckets` / `getTimeBucket` accept `albumIds?: string[]`, `isNotInAlbum?: boolean`, `withSharedAlbums?: boolean`, `withAlbumIds?: boolean`; `TimeBucketAssetResponseDto.albumIds?: string[][]`. Web tasks rely on these names.

**Acceptance criteria / Tests:**
- [ ] AC-18 (medium): Given my asset m1 in my album A, in album S shared with me, in other user's album X (I am not a member) and in my deleted album D, and my asset m2 in no album, when `getTimeBucket(auth, { timeBucket, withAlbumIds: true })`, then parsed `albumIds[idx(m1)]` equals {A, S} (order-insensitive) and `albumIds[idx(m2)]` is `[]`; X and D never appear.
- [ ] AC-19 (medium): Given the same data, when `getTimeBucket` without `withAlbumIds`, then the parsed object has no `albumIds` key (`expect(Object.keys(parsed)).not.toContain('albumIds')`).
- [ ] AC-20: `mise //:open-api` diff shows only additions for the time-bucket endpoints/DTOs (inspect `git diff open-api/immich-openapi-specs.json`); `mise //:sql` regenerated `asset.repository.sql`.
- [ ] AC-21 (manual, reported): On a medium-test database seeded with ≥ 500 own assets in one month, ≥ 20 albums (mix own/shared, ~half the assets in 1–3 albums), one other user with a shared album of ≥ 100 assets, compare `EXPLAIN (ANALYZE, FORMAT JSON)` execution time of the `getTimeBucket` query with `{ withStacked, withPartners, withSharedAlbums, withAlbumIds, albumIds:[2 ids], isNotInAlbum }` vs. the same request with only `{ withStacked, withPartners }`; pass if ratio ≤ 2 (median of 5 runs each). Record numbers and method in `spec-friction.md` (and later in the PR). Suggested method: a temporary, uncommitted medium spec that builds its own `Kysely` instance with a `log` callback (config from `getKyselyConfig` as in `test/utils.ts:getKyselyDB`) passed to `setup(db)`, captures `event.query.sql` + `event.query.parameters` of both calls, then runs `EXPLAIN (ANALYZE, FORMAT JSON) <sql>` with those parameters via `db.executeQuery(CompiledQuery.raw(...))` and reads `Execution Time`. If the ratio is > 2, STOP and ask the user (index changes need approval).

**Implementation steps:**
- [ ] Step 1 — DTO: add `withAlbumIds: stringToBool.optional().describe('Include the IDs of the albums each asset is in (only albums the user owns or that are shared with the user)')` to the query base schema, and to `TimeBucketAssetResponseSchema`:
  ```ts
  albumIds: z
    .array(z.array(z.string()))
    .optional()
    .describe('Array of album IDs per asset (only albums the user can access); present when withAlbumIds is true'),
  ```
  Add `withAlbumIds?: boolean` to `AssetBuilderOptions`.
- [ ] Step 2 — Write failing medium tests AC-18, AC-19; run → fail.
- [ ] Step 3 — Repository `getTimeBucket`: in the `cte` select add
  ```ts
  .$if(!!options.withAlbumIds, (qb) =>
    qb.select((eb) =>
      sql<string[]>`array(${eb
        .selectFrom('album_asset')
        .innerJoin('album', (join) => join.onRef('album.id', '=', 'album_asset.albumId').on('album.deletedAt', 'is', null))
        .innerJoin('album_user', (join) =>
          join.onRef('album_user.albumId', '=', 'album.id').on('album_user.userId', '=', auth.user.id),
        )
        .whereRef('album_asset.assetId', '=', 'asset.id')
        .select('album_asset.albumId')})`.as('albumIds'),
    ),
  )
  ```
  and in `agg`: `.$if(!!options.withAlbumIds, (qb) => qb.select((eb) => eb.fn.coalesce(eb.fn('json_agg', ['albumIds']), sql.lit('[]')).as('albumIds')))`. Use `json_agg` (not `array_agg`: Postgres cannot aggregate arrays of different lengths). Extend the Task-1 "all photos" `@GenerateSql` variant with `withAlbumIds: true`. `withAlbumIds` has no effect on `getTimeBuckets`.
- [ ] Step 4 — Run medium tests → pass.
- [ ] Step 5 — `mise //:open-api` then `mise //:sql` (needs the dev DB/Docker; see `docs/fork/development.md`). Then `mise //:sdk:build` so the web sees the new SDK types. Inspect diffs: additions only.
- [ ] Step 6 — Performance check AC-21 as described; log result.
- [ ] Step 7 — `mise //server:format-fix`, `mise //server:checklist`; commit `feat(all-photos): album ids in time buckets, regenerate open-api and sql`.

---

### Task 3: Web foundations — TimelineAsset `albumIds`, mock API support, route helper, URL state module

**Files:**
- `web/src/lib/managers/timeline-manager/types.ts` (+1 line)
- `web/src/lib/managers/timeline-manager/timeline-month.svelte.ts` (~3 lines)
- `web/src/lib/route.ts` (+1 line)
- `web/src/lib/components/all-photos/all-photos-state.ts` (new), `all-photos-state.spec.ts` (new)
- `web/test/common/data.ts`, `web/test/common/handlers.ts`

**Guidelines:** `web/AGENTS.md`; spec section 2 (URL state), 3, 6, edge case 1; decisions D-9, D-23, D-28, D-37a, D-42, D-43.

**Interfaces:**
- Consumes: regenerated SDK (Task 2): `TimeBucketAssetResponseDto.albumIds?: string[][]`, `TimeBucketDto` params.
- Produces:
  - `TimelineAsset.albumIds?: string[]`.
  - `Route.allPhotos: () => '/all-photos'` (in the `// photos` group).
  - `all-photos-state.ts` exports:
    ```ts
    export const AllPhotosParam = { Shared: 'shared', Owners: 'owners', Labels: 'labels', Albums: 'albums', NotInAlbum: 'notInAlbum' } as const;
    export type AllPhotosState = { includeShared: boolean; showOwners: boolean; showLabels: boolean; albumIds: string[]; notInAlbum: boolean };
    export const defaultAllPhotosState: AllPhotosState; // { includeShared: true, showOwners: true, showLabels: false, albumIds: [], notInAlbum: false }
    export const parseAllPhotosState: (params: URLSearchParams) => AllPhotosState;
    export const toAllPhotosUrl: (current: URL, state: AllPhotosState) => URL; // copy of `current` with only deviations written; other params (e.g. `at`) kept
    export const withValidAlbums: (state: AllPhotosState, knownAlbumIds: ReadonlySet<string>) => AllPhotosState; // drops unknown album ids
    export const isFilterActive: (state: AllPhotosState) => boolean; // !includeShared || albumIds.length > 0 || notInAlbum
    export const hasAlbumFilter: (state: AllPhotosState) => boolean; // albumIds.length > 0 || notInAlbum
    export const toTimelineOptions: (state: AllPhotosState) => TimelineManagerOptions; // expects already-validated state
    export const matchesAlbumFilter: (state: AllPhotosState, assetAlbumIds: string[]) => boolean;
    ```
  - Mock API: `TimelineFilter` gains `albumIds?: string[]; isNotInAlbum?: boolean; withAlbumIds?: boolean`; `MockData.timeBucket()` returns `albumIds` (per asset, from `albumAssets`, only for albums in `this.albums`) when `withAlbumIds` is truthy; `timelineAssets()` applies OR/union semantics; handler `getUser: ({ params }) => data.getUser(params.id) ? { json: <UserResponseDto> } : notFound`.

**Acceptance criteria / Tests (vitest unit, `all-photos-state.spec.ts`):**
- [ ] Parse: empty params → `defaultAllPhotosState`; `shared=0&owners=0&labels=1&albums=a,b&notInAlbum=1` → `{ includeShared: false, showOwners: false, showLabels: true, albumIds: ['a','b'], notInAlbum: true }`; `albums=` (empty) → `albumIds: []`; unknown values (`shared=yes`) → default for that key.
- [ ] Serialize: `toAllPhotosUrl(new URL('http://x/all-photos?at=1&shared=0'), defaultAllPhotosState)` → search is `?at=1` (deviations removed, `at` kept); non-default state writes exactly `shared=0`, `owners=0`, `labels=1`, `albums=a,b`, `notInAlbum=1`; round-trip parse(serialize(s)) equals s for 3 sample states.
- [ ] `withValidAlbums`: `albumIds: ['a','x']` with known `{a}` → `['a']`.
- [ ] `isFilterActive`: false for default; true for each of shared off, one album, notInAlbum; `showOwners`/`showLabels` do not count.
- [ ] `toTimelineOptions`: default → `{ visibility: AssetVisibility.Timeline, withStacked: true, withPartners: true, withSharedAlbums: true }` and **no** keys `albumIds`, `isNotInAlbum`, `withAlbumIds` (use `toStrictEqual`); `includeShared: false` → no `withSharedAlbums` key (AC-7); `showLabels` → `withAlbumIds: true`; `albumIds: ['a']` → `albumIds: ['a'], withAlbumIds: true`; `notInAlbum` → `isNotInAlbum: true, withAlbumIds: true`.
- [ ] `matchesAlbumFilter`: no album filter → always true; `albumIds:[A]` matches `[A,B]`, not `[B]`; `notInAlbum` matches `[]` only; both → matches `[]` or any list containing A.
- [ ] `timeline-month` mapping: covered indirectly by page/medium tests (chips render from `albumIds`); no separate test.
- [ ] `mise //web:check` passes (types for new SDK fields).

**Implementation steps:**
- [ ] Step 1 — `types.ts`: add `albumIds?: string[];` after `longitude` in `TimelineAsset`.
- [ ] Step 2 — `timeline-month.svelte.ts` `addAssets`: after the latitude block add
  ```ts
  if (bucketAssets.albumIds) {
    timelineAsset.albumIds = bucketAssets.albumIds[i] ?? [];
  }
  ```
- [ ] Step 3 — `route.ts`: add `allPhotos: () => '/all-photos',` next to `photos`.
- [ ] Step 4 — Write `all-photos-state.spec.ts` with the cases above; run `cd web && pnpm vitest run src/lib/components/all-photos/all-photos-state.spec.ts` → fail.
- [ ] Step 5 — Implement `all-photos-state.ts`. Boolean params are only written when deviating (`shared=0`, `owners=0`, `labels=1`, `notInAlbum=1`); `albums` comma-joined, removed when empty. `toTimelineOptions` builds the object and omits undefined keys (needed so `TimelineManager.updateOptions`'s `isEqual` and the strict tests work). File header comment: `// fork(all-photos): view state of /all-photos lives only in the URL (spec §2)`.
- [ ] Step 6 — Mock API (`web/test/common/data.ts`): extend `TimelineFilter`; in `timelineAssets` add the album filter (`albumIds` OR, `isNotInAlbum` = asset in no album of `this.albums`; union when both); in `timeBucket` add `...(filter.withAlbumIds ? { albumIds: bucket.map((asset) => this.albumIdsOf(asset.id)) } : {})` with a small private helper. Query params arrive as strings in the mock (check how `params` are parsed in `test/common/dispatcher.ts`; normalise `albumIds` string/array and `'true'` booleans there or in `timelineAssets`). Add the `getUser` handler in `handlers.ts` returning a `UserResponseDto` built from `data.getUser(id)` (id, name, email, profileImagePath, avatarColor, profileChangedAt) or 404.
- [ ] Step 7 — Run the spec → pass; run `mise //web:test` (whole unit suite) to make sure the mock changes break nothing; `mise //web:check`.
- [ ] Step 8 — `mise //web:format-fix`; commit `feat(all-photos): web foundations (url state, albumIds mapping, route)`.

---

### Task 4: Web — album label chips overlay

**Files:**
- `web/src/lib/components/all-photos/album-labels.ts` (new) + `album-labels.spec.ts` (new)
- `web/src/lib/components/all-photos/AlbumLabels.svelte` (new) + `AlbumLabels.spec.ts` (new)

**Guidelines:** `web/AGENTS.md`; spec section 7; decisions D-16, D-17, D-31, D-34, D-38; F-27, F-38.

**Interfaces:**
- Consumes: `TimelineAsset.albumIds` (Task 3); `AlbumResponseDto` (`id`, `albumName`, `createdAt`).
- Produces:
  ```ts
  // album-labels.ts
  export type AlbumChips = { visible: string[]; overflow: number; all: string[] }; // names
  export const getAlbumChips: (albumIds: string[] | undefined, albumsById: ReadonlyMap<string, AlbumResponseDto>) => AlbumChips;
  // ids not in the map are ignored; sorted by album createdAt desc; visible = first 2; overflow = all.length - visible.length
  export const hasBottomBadge: (asset: TimelineAsset, showsOwner: boolean) => boolean; // asset.isFavorite || showsOwner
  ```
  ```svelte
  <!-- AlbumLabels.svelte -->
  Props = { asset: TimelineAsset; albumsById: ReadonlyMap<string, AlbumResponseDto>; showsOwner: boolean; selected: boolean }
  ```
  Root element has `data-testid="album-labels"`, class `pointer-events-none`; chip container `data-testid="album-chips"` with class `bottom-8` (badge row present) or `bottom-1` (none); each chip `data-testid="album-chip"`; overflow chip text `+N`.

**Acceptance criteria / Tests:**
- [ ] AC-27 (`album-labels.spec.ts`): given albums with createdAt 2021..2025 and asset albumIds of 1, 2, 5 albums, `getAlbumChips` returns visible `[newest]`, `[newest, second]` + overflow 0, and for 5 → two newest + overflow 3; `all` holds all 5 names newest first.
- [ ] AC-29: `getAlbumChips([], map)` and `getAlbumChips(undefined, map)` → `visible: []`; unknown ids only → `visible: []`.
- [ ] AC-27 render (`AlbumLabels.spec.ts`, `render` from `vitest-browser-svelte`): 5 albums → chip texts `[newest, second, '+3']`; 1 album → one chip, no `+` chip.
- [ ] AC-28 render: favorite asset (`showsOwner=false`) → chip container has class `bottom-8`; `showsOwner=true` → `bottom-8`; neither → `bottom-1`.
- [ ] AC-29 render: `albumIds: []` → no `album-chips` element.
- [ ] Pointer transparency: root has computed `pointer-events: none` (`getComputedStyle`).
- [ ] Selected: with `selected=true` the root carries the same scale as the thumbnail (`scale-[0.85]` / check `Thumbnail.svelte` selected classes and mirror them, incl. rounded corners if relevant).

**Implementation steps:**
- [ ] Step 1 — Write `album-labels.spec.ts` → fail; implement `album-labels.ts` → pass.
- [ ] Step 2 — Write `AlbumLabels.spec.ts` (render cases above) → fail.
- [ ] Step 3 — Implement `AlbumLabels.svelte`:
  - Derive `chips = getAlbumChips(asset.albumIds, albumsById)`; render nothing when `chips.visible.length === 0`.
  - Markup: root `<div class="pointer-events-none absolute inset-0 …">` (+ selected scale classes copied from `Thumbnail.svelte`); chip container `<div class="absolute inset-e-2 inset-s-2 flex flex-wrap-reverse justify-end gap-1 {offset}">`; chip `<span class="text-white-shadow max-w-full truncate rounded-full bg-black/50 px-2 text-xs leading-5 font-medium text-white">` (owner-badge text style + pill — the only new styling). Offset: `hasBottomBadge(asset, showsOwner) ? 'bottom-8' : 'bottom-1'` (verify visually that `bottom-8` sits one row above the heart/owner badge; adjust the class if needed and keep tests in sync).
  - Hover tooltip: in `onMount`, take `container.parentElement` (the thumbnail cell rendered by `AssetLayout`) and add `pointermove` / `pointerleave` listeners; on move with `event.pointerType !== 'touch'`, set `open = isInside(event, container.getBoundingClientRect())`; on leave set `open = false`; remove listeners in the cleanup. Render `@immich/ui` `Tooltip` with `text={chips.all.join(' · ')}` and `bind:open`, using its `child` snippet to render the chip container as trigger (spread props, keep `pointer-events-none`). Check the actual `Tooltip` API in `node_modules/@immich/ui` (props `text`, `open`, `child`). Do not render a tooltip when `mediaQueryManager.pointerCoarse`.
  - Header comment: `// fork(all-photos): album label chips, rendered via <Timeline customThumbnailLayout> (spec §7)`.
- [ ] Step 4 — Run both specs → pass; `mise //web:check`; `mise //web:format-fix`; commit `feat(all-photos): album label chips`.

---

### Task 5: Web — filter dialog `AllPhotosFilterModal`

**Files:**
- `web/src/lib/components/all-photos/AllPhotosFilterModal.svelte` (new) + `AllPhotosFilterModal.spec.ts` (new)
- `i18n/en.json`, `i18n/de.json`

**Guidelines:** `web/AGENTS.md` ("Add a modal", "Use a translation"); spec section 8, edge case 2, AC-22, AC-25; decisions D-18, D-24, D-43, D-44, D-48; source to mirror: `web/src/lib/modals/PeopleFilterModal.svelte`, placeholders of `web/src/lib/modals/AlbumPickerModal.svelte` (lines ~160-175).

**Interfaces:**
- Consumes: `AllPhotosState` (Task 3); `getAllAlbumsQuery` from `#lib/queries/album.query.ts`; `albumViewSettings` from `#lib/stores/preferences.store.ts`; `sortAlbums` from `#lib/utils/album-utils.ts`; `handleError` from `#lib/utils/handle-error.ts`.
- Produces:
  ```ts
  type Props = { state: AllPhotosState; onClose: (state?: AllPhotosState) => void };
  ```
  Returns only the filter part changed (`includeShared`, `albumIds`, `notInAlbum`); `showOwners`/`showLabels` are passed through unchanged. Opened with `modalManager.show(AllPhotosFilterModal, { state })`.
  - New i18n keys (en / de):
    - `all_photos_include_shared_albums`: "Include shared albums" / "Geteilte Alben einbeziehen"
    - `all_photos_include_shared_albums_description`: "Photos from albums others shared with you" / "Fotos aus Alben, die andere mit dir geteilt haben"
  - Reused keys: `filters`, `assets`, `albums`, `not_in_any_album`, `reset`, `shared`, `errors.something_went_wrong`.

**Acceptance criteria / Tests (component tests with `test` from `#test/unit/fixtures.ts`, `data.addAlbums(...)`, `api` fixture):**
- [ ] AC-22: Given two own albums and one album shared with me (owner = another user in `albumUsers` with role owner), when the modal renders, then it shows heading `assets` with the checkbox labelled `all_photos_include_shared_albums` (checked by default) and hint text, heading `albums` with first row `not_in_any_album` followed by the three album names in the order of `sortAlbums(albums, $albumViewSettings)`; only the shared-with-me row has the shared marker (an `Icon` with `aria-label`/title `shared`).
- [ ] Given state with `albumIds: [A]`, `notInAlbum: true`, `includeShared: false`, the corresponding checkboxes are pre-set.
- [ ] Submit: toggling album B and submitting calls `onClose` with `albumIds` containing A and B; Reset then submit → `{ includeShared: true, albumIds: [], notInAlbum: false }` with `showOwners`/`showLabels` unchanged.
- [ ] Loading: while `getAllAlbums` is pending (handler returning a never-resolving / delayed response), three `animate-pulse` rows are shown in the album section.
- [ ] AC-25: Given `getAllAlbums` responds 500, the modal still renders, an error toast appears (`errors.something_went_wrong` or the `handleError` toast), no album rows, the `not_in_any_album` row is present and the include-shared checkbox works. (The "button enabled" half is tested in Task 6.)
- [ ] Both new keys exist in `en.json` and `de.json`; `mise //:i18n:format-fix` leaves no diff afterwards.

**Implementation steps:**
- [ ] Step 1 — Add the 2 keys to `i18n/en.json` and `i18n/de.json`; run `mise //:i18n:format-fix`.
- [ ] Step 2 — Write the spec → fail.
- [ ] Step 3 — Implement: `createQuery(getAllAlbumsQuery, () => queryClient)` as in `AlbumPickerModal`; `$effect` that calls `handleError(query.error, $t('errors.something_went_wrong'))` once when `query.isError`. Sort with `sortAlbums(albums, { sortBy: $albumViewSettings.sortBy, orderBy: $albumViewSettings.sortOrder })`. Shared-with-me = album where `albumUsers` has no `{ role: AlbumUserRole.Owner, user.id === authManager.user.id }`; marker icon `mdiAccountMultipleOutline` (or the icon upstream uses for shared albums in album cards — check `AlbumCard`/`AlbumsTable`) with `aria-label={$t('shared')}`. `FormModal title={$t('filters')} icon={mdiTune} size="small"`; sections with `Text` headings; rows = `Label` + `Checkbox` like PeopleFilterModal (unique ids `all-photos-filter-…`); footer Reset button as in PeopleFilterModal; `onSubmit` → `onClose({...state, includeShared, albumIds, notInAlbum})`. The album list is scrollable (`max-h-…` + `overflow-y-auto`); no search, no covers.
- [ ] Step 4 — Run spec → pass; `mise //web:check`; format; commit `feat(all-photos): filter dialog`.

---

### Task 6: Web — the `/all-photos` page

**Files:**
- `web/src/routes/(user)/all-photos/[[photos=photos]]/[[assetId=id]]/+page.svelte`, `+page.ts`, `page.spec.ts` (new)
- `web/src/lib/components/all-photos/owner-users.ts` (new)
- `i18n/en.json`, `i18n/de.json`

**Guidelines:** `web/AGENTS.md` ("Add a page", "Page tests"); spec sections 1, 2, 4, 6 ("Album list on the web"), 9, 10, AC-5..AC-9, AC-23, AC-24, AC-26, AC-32, AC-34a; decisions D-21, D-28, D-30, D-36, D-41, D-42, D-46. Sources to mirror: Photos page (selection bar), Favorites page (`UserPageLayout title`), People page (`IconButton` filter + `goto(url, { reset: false })`), album page (`ButtonContextMenu` + `MenuOption` for asset owners).

**Interfaces:**
- Consumes: Tasks 3–5 exports; `Route.allPhotos()`; `getAllAlbumsQuery`; `Timeline` props `options`, `albumUsers`, `customThumbnailLayout`, `empty`, `enableRouting`, `bind:timelineManager`, `assetInteraction`, `withStacked`, `removeAction`, `onEscape`.
- Produces:
  ```ts
  // owner-users.ts
  export const getOwnerUserQuery: (id: string) => QueryOptions // queryKey ['all-photos', 'user', id], queryFn getUser({ id }, { signal })
  export const collectOwnerIds: (months: TimelineMonth[], currentUserId: string) => string[] // distinct ownerIds of loaded assets, minus current user, stable order
  ```
  - New i18n keys (en / de): `show_album_labels` "Show album labels" / "Album-Labels anzeigen"; `hide_album_labels` "Hide album labels" / "Album-Labels ausblenden"; `no_photos_match_filter` "No photos match the filter" / "Keine Fotos entsprechen dem Filter"; `reset_filter` "Reset filter" / "Filter zurücksetzen".

**Acceptance criteria / Tests (`page.spec.ts`, `router.goto(url)` + `render(Page, load)` + `settle()`):**
- [ ] AC-5: title `all_photos` is shown; exactly two header buttons found by accessible name `filters` and `display_options`.
- [ ] AC-6: plain `/all-photos` → `expect(api.getTimeBuckets).toHaveBeenCalledWith(expect.objectContaining({ withPartners: true, withSharedAlbums: true }))` (adapt to the `api` spy's argument shape, see `test/common/spec.ts`).
- [ ] AC-7: `/all-photos?shared=0` → `getTimeBuckets` called with params lacking `withSharedAlbums`.
- [ ] AC-8: from `/all-photos`, choosing `hide_asset_owners` in the display menu → `router.url` search contains `owners=0`; `show_album_labels` → `labels=1`; applying the filter modal with one album → `albums=<id>`; Reset in the modal + submit → filter params removed.
- [ ] AC-23: `?shared=0`, `?albums=<known id>`, `?notInAlbum=1` → the `filters` button shows the indicator (check how `IconButton indicator` renders — e.g. a child element/class — and assert that); `/all-photos` → no indicator; `?albums=<unknown id>` → no indicator.
- [ ] AC-24: with album A known and `?albums=A,unknown` → `getTimeBuckets` called with `albumIds: [A]` only.
- [ ] AC-25 (button half): with `getAllAlbums` → 500, the `filters` button is enabled and opens the dialog.
- [ ] AC-26: empty bucket mock + `?albums=A` → text `no_photos_match_filter` and a `reset_filter` button; clicking it → URL without `albums`. Without filter and no assets → upstream `no_assets_message` placeholder.
- [ ] AC-32: with `?labels=1` and asset X in album A: emitting `eventManager.emit('AlbumAddAssets', { assetIds: [X], albumIds: [B] })` → X's chips show A and B; with `?notInAlbum=1` and X in no album, emitting AlbumAddAssets for X → X's thumbnail disappears; with `?albums=A` and X only in A, emitting `AlbumRemoveAssets { assetIds:[X], albumIds:[A] }` → X disappears.
- [ ] AC-34a: choosing `hide_asset_owners` → URL `owners=0` and no owner name visible on a partner asset (owner name visible before).
- [ ] AC-9: `grep -rnE "localStorage|sessionStorage|updateMyPreferences" "web/src/routes/(user)/all-photos" web/src/lib/components/all-photos` → 0 hits.
- [ ] i18n: 4 new keys in both files; `mise //:i18n:format-fix` clean.

**Implementation steps:**
- [ ] Step 1 — Add the 4 keys to en/de; `mise //:i18n:format-fix`.
- [ ] Step 2 — `+page.ts`: like Favorites (`authenticate(url)`, `getFormatter`, `meta.title = $t('all_photos')`); additionally prefetch `queryClient.prefetchQuery(getAllAlbumsQuery())` without awaiting failure (wrap so errors never reject the load).
- [ ] Step 3 — `owner-users.ts`: implement both functions; `collectOwnerIds` iterates `month.getAssets()`.
- [ ] Step 4 — Write `page.spec.ts` with the cases above → fail.
- [ ] Step 5 — `+page.svelte` (header comment `// fork(all-photos): page composition after routes/(user)/photos/[[assetId=id]]/+page.svelte`):
  - `const state = $derived(parseAllPhotosState(page.url.searchParams))`.
  - Albums: `const albumsQuery = createQuery(getAllAlbumsQuery, () => queryClient)`; `albumsById = $derived(new Map((albumsQuery.data ?? []).map((a) => [a.id, a])))`.
  - Valid state: if the album list is loaded → `withValidAlbums(state, new Set(albumsById.keys()))`; if it failed → `withValidAlbums(state, new Set())`; while pending and `state.albumIds.length > 0` → options get `deferInit: true` (check `TimelineManagerOptions.deferInit` semantics) so no unknown ids are ever sent.
  - `options = $derived(toTimelineOptions(validState))` — note `$derived` must produce a new object only when values change (TimelineManager compares with `isEqual`, so a fresh equal object is fine).
  - Owners: `ownerIds = $derived(collectOwnerIds(timelineManager?.months ?? [], authManager.user.id))`; `ownerQueries = createQueries(() => ({ queries: ownerIds.map(getOwnerUserQuery) }), () => queryClient)` (check the svelte-query v6 API used in the repo); `albumUsers = $derived(validState.showOwners ? ownerQueries.flatMap((q) => (q.data ? [q.data] : [])) : [])`.
  - No live updates: `$effect(() => { if (timelineManager?.isInitialized) timelineManager.disconnect(); })` with a comment pointing to spec edge case 7.
  - Album events: `<OnEvents onAlbumAddAssets={…} onAlbumRemoveAssets={…} />`: `timelineManager.update(assetIds, (asset) => { if (asset.albumIds) asset.albumIds = add/remove })`; then if `hasAlbumFilter(validState)` collect the affected ids whose updated `albumIds` fail `matchesAlbumFilter` and `timelineManager.removeAssets(ids)`. Only handle album ids that are in `albumsById` for adds (all albums the user can add to are visible).
  - Navigation: `const navigate = (next: AllPhotosState) => goto(toAllPhotosUrl(page.url, next), { reset: false })` (check `goto` options used on People page: `{ reset: false }` is a custom option of the app's `goto` wrapper? — verify which `goto` People imports and mirror it).
  - Header (`UserPageLayout title={data.meta.title} hideNavbar={assetMultiSelectManager.selectionActive} scrollbar={false}`), `buttons` snippet: `IconButton shape="round" color="secondary" variant="ghost" icon={mdiTune} aria-label={$t('filters')} indicator={isFilterActive(validState) ? 'primary' : undefined}` → `modalManager.show(AllPhotosFilterModal, { state: validState })` and `navigate(result)` when a result is returned; `ButtonContextMenu icon={mdiEyeOutline} title={$t('display_options')} color="secondary"` with two `MenuOption`s: owners (`mdiAccountEye`/`mdiAccountEyeOutline`, `hide_asset_owners`/`view_asset_owners`) and labels (`mdiTagOutline`/`mdiTagOffOutline` or similar, `hide_album_labels`/`show_album_labels`). Ensure the menu trigger's accessible name is `display_options`.
  - `<Timeline enableRouting withStacked bind:timelineManager {options} {albumUsers} assetInteraction={assetMultiSelectManager} removeAction={AssetAction.ARCHIVE} onEscape={handleEscape} customThumbnailLayout={validState.showLabels ? labels : undefined}>` with `{#snippet labels(asset)}<AlbumLabels {asset} {albumsById} showsOwner={albumUsers.some((u) => u.id === asset.ownerId)} selected={assetMultiSelectManager.hasSelectedAsset(asset.id)} />{/snippet}` (check the selection API name on `AssetMultiSelectManager`), and `empty` snippet: filter active → `EmptyPlaceholder text={$t('no_photos_match_filter')}` + reset (`navigate({ ...validState, includeShared: true, albumIds: [], notInAlbum: false })`; check `EmptyPlaceholder` props for an action button/`onClick`); else upstream text `no_assets_message` with `onClick={() => openFileUploadDialog()}` as on Photos. No memories carousel.
  - Selection bar: copy the Photos page `{#if assetMultiSelectManager.selectionActive}<AssetSelectControlBar>…` block verbatim (same actions, same order, `isLinkActionAvailable`, `handleLink`, `handleUnlink`, `handleSetVisibility`, `handleEscape`), with the source comment.
- [ ] Step 6 — Run `page.spec.ts` → pass; `mise //web:test`; `mise //web:check`; AC-9 grep; format; commit `feat(all-photos): all photos page`.

---

### Task 7: Web — Explore entry section with preload

**Files:**
- `web/src/lib/components/all-photos/all-photos-preview.ts` (new)
- `web/src/lib/components/all-photos/AllPhotosExploreSection.svelte` (new)
- `web/src/routes/(user)/explore/+page.ts` (≤ 3 lines), `web/src/routes/(user)/explore/+page.svelte` (+2 lines)
- `web/test/medium/specs/all-photos/explore-section.spec.ts` (new)

**Guidelines:** `web/AGENTS.md` (medium tests); spec section 1, AC-1..AC-4; decisions D-20, D-26, D-39, D-45.

**Interfaces:**
- Consumes: `defaultAllPhotosState`, `toTimelineOptions` (Task 3); `Route.allPhotos()`; SDK `getTimeBuckets`, `getTimeBucket`.
- Produces:
  ```ts
  export type AllPhotosPreviewAsset = { id: string; isImage: boolean };
  export const loadAllPhotosPreview: () => Promise<AllPhotosPreviewAsset[]>; // ≤ 12, newest first; never rejects (returns [])
  ```
  `AllPhotosExploreSection` Props `{ assets: AllPhotosPreviewAsset[] }`.

**Acceptance criteria / Tests (Playwright medium, `mise //web:test-medium -- all-photos/explore-section`):**
- [ ] AC-1: seed 8 assets in the newest month and 8 in the previous month (plus people so the People section renders); open `/explore` → the first section heading is `all_photos` (above `people`), 12 thumbnails in the section, `api.getTimeBucket` called exactly 2 times (≤ 3), and the calls completed before the heading is visible (assert call count right after the heading becomes visible).
- [ ] AC-2: clicking a thumbnail → URL `/all-photos`, no asset viewer element; clicking `view_all` → URL `/all-photos`.
- [ ] AC-3: no assets → heading `all_photos` and `view_all` present, 0 thumbnails.
- [ ] AC-4: `getTimeBuckets` mocked to 500 → `people` section visible, `all_photos` heading + `view_all` present, 0 thumbnails, `logger` fixture has no uncaught page error (assert the expected failed request if the fixture requires it).

**Implementation steps:**
- [ ] Step 1 — Write the medium spec → fail (build first per web/AGENTS.md).
- [ ] Step 2 — `all-photos-preview.ts`: `const options = toTimelineOptions(defaultAllPhotosState)`; `getTimeBuckets(options)`; iterate the first ≤ 3 buckets sequentially calling `getTimeBucket({ ...options, timeBucket })`, appending `{ id, isImage }` until 12; whole body in `try/catch` returning `[]` on error. Comment `// fork(all-photos)`.
- [ ] Step 3 — `AllPhotosExploreSection.svelte`: markup copied from the "Recently added" row (comment naming the source), heading `$t('all_photos')`, `view_all` link `Route.allPhotos()`, thumbnails as `<a href={Route.allPhotos()}>` (not buttons opening the viewer) with `<img src={getAssetMediaUrl({ id, size: AssetMediaSize.Thumbnail })} alt={$t(asset.isImage ? 'image' : 'video')} …>`; always rendered, row empty when `assets.length === 0`.
- [ ] Step 4 — `explore/+page.ts`: add `loadAllPhotosPreview()` as a fourth entry of the `Promise.all` (`const [explore, people, , allPhotos] = …`) and return `allPhotos`. `explore/+page.svelte`: import + `<AllPhotosExploreSection assets={data.allPhotos} />` as first child of `UserPageLayout`.
- [ ] Step 5 — Run the medium spec → pass; run the existing Explore-related unit/medium tests if any (`grep -rl explore web/test/medium/specs web/src --include=*.spec.ts`); `mise //web:check`; format; commit `feat(all-photos): explore entry section`.

---

### Task 8: Web — medium tests for the page flows

**Files:**
- `web/test/medium/specs/all-photos/all-photos.spec.ts` (new)
- fixes in fork files from Tasks 3–6 if tests reveal bugs; `web/test/medium/app.ts` only if a locator helper is clearly reusable (prefer local helpers in the spec)

**Guidelines:** `web/AGENTS.md` (medium tier: `app`, `data`, `api`, `logger` fixtures; unasserted mutations/errors fail the test); spec ACs 10, 11, 12, 30, 31, 33, 34, 35; existing examples in `web/test/medium/specs/timeline/timeline.spec.ts`.

**Interfaces:**
- Consumes: everything from Tasks 3–7; mock `getUser` handler (Task 3).
- Produces: nothing new.

**Acceptance criteria / Tests:**
- [ ] AC-10: open `/all-photos?albums=A&labels=1` (A known), click a thumbnail → asset viewer open, URL keeps `albums=A&labels=1`; close → URL params unchanged and only A's assets visible.
- [ ] AC-11: on `/all-photos`, emit a mocked websocket `on_upload_success` for a new own asset (see how the medium tier mocks websocket events in existing specs) → no new thumbnail appears.
- [ ] AC-12: select an own asset → favorite → heart icon (`data-testid="favorite-icon"`) shown without reload; select an own asset → delete → thumbnail removed (assert the `deleteAssets`/`updateAssets` mutation via `api`).
- [ ] AC-30: with labels on, click on a chip's position (`page.mouse.click` at the chip's bounding box center) → asset viewer opens; `getComputedStyle` of `[data-testid="album-labels"]` is `pointer-events: none`.
- [ ] AC-31: asset in 5 albums with labels on, hover over the chip area → tooltip text contains all 5 names in newest-first order.
- [ ] AC-33: own asset, partner asset (owner P), shared-album asset (owner S) → P's and S's names shown, own asset shows no name.
- [ ] AC-34: asset whose `ownerId` U is neither album member nor partner → exactly one `getUser` call with id U and U's name shown; a second asset of U causes no further `getUser` call.
- [ ] AC-35: mixed selection (own + other's asset) → `favorite`/menu ownership actions absent; shared link, add to album, download, select all present.

**Implementation steps:**
- [ ] Step 1 — Read `web/test/medium/specs/timeline/timeline.spec.ts`, `web/test/medium/fixtures.ts`, `web/test/medium/app.ts` for patterns (seeding users/partners/albums, websocket mocks, selection gestures).
- [ ] Step 2 — Write the spec, one `test` per AC; run `mise //web:test-medium -- all-photos/all-photos` → fix failures in fork code (never in upstream files; ASK FIRST if an upstream change seems needed, e.g. `navigation.ts` for AC-10).
- [ ] Step 3 — All pass; `mise //web:check`; format; commit `test(all-photos): medium tests for page flows`.

---

### Task 9: Docs, Definition of Done, manual verification

**Files:**
- `docs/fork/README.md`, `docs/fork/upgrading.md`
- `docs/nessy/specs/2026-12-01_photos-timeline-filters/spec-friction.md`, `process-friction.md` (finalise)

**Guidelines:** `CLAUDE.md` Definition of Done; spec AC-36..AC-38.

**Interfaces:** none.

**Acceptance criteria / Tests:**
- [ ] AC-38: `docs/fork/README.md` "Features" replaces "None yet." with a line: `- **All photos** (`/all-photos`, entry on Explore) — timeline of own, partner and shared-album assets with album filter, album labels and owner names. Fork-only page; server album filter possibly upstreamable (without `withSharedAlbums`).` (keep the explanatory sentence). `docs/fork/upgrading.md` step 5 gets: `- **All photos selection bar:** compare `web/src/routes/(user)/photos/[[assetId=id]]/+page.svelte` with `web/src/routes/(user)/all-photos/[[photos=photos]]/[[assetId=id]]/+page.svelte` and port new Photos actions.` Verify: `grep -n "All photos" docs/fork/README.md` hits; `grep -n "All photos" docs/fork/upgrading.md | grep -i "selection bar"` hits.
- [ ] AC-36: run the `git diff --name-only --diff-filter=M main...HEAD | grep -vE '…'` command from the spec (copy verbatim from spec.html AC-36) → empty output.
- [ ] AC-37: `mise //server:checklist`, `mise //web:checklist`, `mise //web:check` green; `mise //server:format-fix` / `mise //web:format-fix` leave no diff; every new key in both i18n files (`node -e` script comparing the 6 keys).
- [ ] AC-20 part: `git diff main -- server/test/medium/specs/services/timeline.service.spec.ts | grep '^-[^-]'` → empty.
- [ ] UI check in the running `mise dev` stack (if the stack and a second user are available): Explore section, filter, labels, owner names; otherwise state clearly in the final report that the manual check is left to the user.

**Implementation steps:**
- [ ] Step 1 — Update both docs files.
- [ ] Step 2 — Run all DoD commands; fix failures in the commit of the responsible task area.
- [ ] Step 3 — Finalise friction logs; commit `docs(all-photos): fork docs and friction notes` (the spec folder + plan are committed in the first commit of the branch).
