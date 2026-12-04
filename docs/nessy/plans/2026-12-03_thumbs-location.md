# Thumbnail SSD Cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use nessy:subagent-driven-development (recommended) or nessy:executing-plans to implement this plan task-by-task. Acceptance criteria and Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve timeline grid thumbnails from an optional local SSD cache while the Storage Box `thumbs/` folder stays the only primary location.

**Architecture:** A new `ThumbnailCacheCore` (module-level state, instantiated by callers with their own repositories) holds path mapping, the guarded copy, read-through `resolve()` and `replace()`. A new `ThumbnailCacheService` validates the cache at bootstrap in every worker, queues and runs the `ThumbnailCacheSync` housekeeping job on the `BackgroundTask` queue. Upstream files get thin wiring only: `viewThumbnail()`, `syncFiles()`, `handleNightlyJobs()`, two repository queries, env variables, enums.

**Tech Stack:** no new libraries. NestJS services, Kysely, BullMQ (existing), vitest.

**Spec:** `docs/nessy/specs/2026-12-03_thumbs-location/spec.html` · **Journal:** `docs/nessy/specs/2026-12-03_thumbs-location/decisions.md` (check it first on any ambiguity; D-16 has the implementation shape).

## Global Constraints

- Branch `feat/thumbs-location`; PR against `noahzuch/immich` `main`; title `feat(thumbnail-cache): serve grid thumbnails from an optional SSD cache`.
- Env variables: `IMMICH_THUMBNAIL_CACHE_LOCATION` (absolute path; unset = feature off, exact upstream behaviour) and `IMMICH_THUMBNAIL_CACHE_MIN_FREE` (GB, integer ≥ 0, default `5`).
- Cache file layout: `<root>/<assetId[0:2]>/<assetId[2:4]>/<assetId>_thumbnail[_edited]_<updateId>.<ext>`, `<ext>` = extension of the Storage Box file. Temp files: `<final>.tmp-<8 hex chars>`.
- Only files of type `thumbnail` are cached. Never preview, fullsize or person face crops.
- At most 4 concurrent read-through copies per process; excess misses are skipped.
- Temp files older than 1 hour are removed by the sync job.
- No change under `server/src/schema`, no migration. API change additive only: `JobName.ThumbnailCacheSync`. `DatabaseLock.ThumbnailCacheSync = 860`.
- No web/mobile changes, no UI, no i18n strings, no admin queue card, no nightly-task toggle.
- Cache errors never reach a client and never stop the server from starting.
- Never hand-edit generated files (OpenAPI spec, Dart/TS SDK, `server/src/queries/*.sql`); regenerate with `mise //:open-api` and `mise //:sql`.
- Commit messages per task (WIP commits are fine; the PR is squash-merged). End commit messages with the attribution line from the session reminder.

**Global Guidelines:**

- `CLAUDE.md` (fork rules, Definition of Done)
- `docs/fork/development.md` (daily workflow, DoD commands)
- Spec Boundaries section (`ALWAYS` / `ASK FIRST` / `NEVER`) in `spec.html`. In particular: ASK FIRST if you find a code path that rewrites thumbnail files without going through `MediaService.syncFiles()`.

**Test commands** (run from `server/`):

- Unit: `pnpm vitest --config test/vitest.config.mjs --run <file>`
- Medium (needs Docker for testcontainers): `pnpm vitest --config test/vitest.config.medium.mjs --run <file>`

---

## File Structure

| File | New/changed | Responsibility |
|---|---|---|
| `server/src/dtos/env.dto.ts` | changed | parse the two env variables |
| `server/src/repositories/config.repository.ts` | changed | expose `storage.thumbnailCache` in `EnvData` |
| `server/test/repositories/config.repository.mock.ts` | changed | default `thumbnailCache` in mock env |
| `server/src/cores/thumbnail-cache.core.ts` | new | state, path mapping, regexes, guarded copy, `resolve`, `replace` |
| `server/src/cores/thumbnail-cache.core.spec.ts` | new | unit tests for the core |
| `server/src/repositories/asset.repository.ts` | changed | `getForThumbnail` also selects `isEdited` + `updateId` |
| `server/src/repositories/asset-job.repository.ts` | changed | `streamThumbnailCacheFiles()`, `getThumbnailCacheFile()` |
| `server/test/medium/specs/repositories/asset-job.repository.spec.ts` | changed | medium tests for the new queries |
| `server/src/queries/*.sql` | regenerated | `mise //:sql` |
| `server/src/services/asset-media.service.ts` (+ `.spec.ts`) | changed | `viewThumbnail()` serves cached path |
| `server/src/services/media.service.ts` (+ `.spec.ts`) | changed | `syncFiles()` calls `replace()` |
| `server/src/enum.ts`, `server/src/types.ts` | changed | `JobName`, `DatabaseLock`, `JobItem` |
| `server/src/services/thumbnail-cache.service.ts` (+ `.spec.ts`) | new | bootstrap validation, sync job, queuing |
| `server/src/services/index.ts` | changed | register service |
| `server/src/services/queue.service.ts` (+ `.spec.ts`) | changed | nightly queuing |
| `open-api/**`, `mobile/openapi/**` | regenerated | `mise //:open-api` |
| `docs/fork/README.md` | changed | feature entry + deployment note |

---

### Task 1: Repository queries

**Files:**
- `server/src/repositories/asset.repository.ts`
- `server/src/repositories/asset-job.repository.ts`
- `server/test/medium/specs/repositories/asset-job.repository.spec.ts`
- `server/test/medium/specs/repositories/asset.repository.spec.ts`
- `server/src/queries/asset.repository.sql`, `server/src/queries/asset.job.repository.sql` (regenerated; exact file names as produced by `mise //:sql`)

**Guidelines:** `CLAUDE.md` ("never hand-edit generated files"); existing medium tests in the same spec files.

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  ```ts
  // AssetRepository.getForThumbnail(id, type, isEdited) now returns additionally:
  { fileIsEdited: boolean | null; fileUpdateId: string | null }
  // AssetJobRepository
  streamThumbnailCacheFiles(): AsyncIterableIterator<{ assetId: string; isEdited: boolean; updateId: string; path: string }>;
  getThumbnailCacheFile(assetId: string, isEdited: boolean): Promise<{ updateId: string; path: string } | undefined>;
  ```

**Acceptance criteria / Tests:**

- [ ] Medium `streamThumbnailCacheFiles`: given an asset with a thumbnail file, an edited thumbnail file and a preview file, when the stream is consumed, then it yields exactly the two thumbnail rows with `assetId`, `isEdited`, `updateId` (a uuid) and `path`; given no files, it yields nothing. (AC-10 query part)
- [ ] Medium `getThumbnailCacheFile`: given an asset with an unedited and an edited thumbnail, when called with `(id, true)`, then it returns the edited row's `updateId` and `path`; with an unknown id it returns `undefined`.
- [ ] Medium `getForThumbnail`: given an asset with a thumbnail file, when called with `(id, AssetFileType.Thumbnail, false)`, then the result contains `fileIsEdited: false` and `fileUpdateId` equal to the row's `updateId`.
- [ ] `mise //:sql` run; the regenerated `server/src/queries/*.sql` files are committed and `git status --porcelain` is clean afterwards. (AC-14)
- [ ] `git diff main --stat -- server/src/schema` is empty. (AC-14)

**Implementation steps:**

- [ ] Write the medium tests (use `ctx.newUser`, `ctx.newAsset`, `ctx.newAssetFile({ assetId, type, path, isEdited })` as in existing tests). Run `pnpm vitest --config test/vitest.config.medium.mjs --run test/medium/specs/repositories/asset-job.repository.spec.ts test/medium/specs/repositories/asset.repository.spec.ts`; they fail.
- [ ] `asset.repository.ts` `getForThumbnail`: extend the select:
  ```ts
  .select([
    'asset.originalPath',
    'asset.originalFileName',
    'asset_file.path as path',
    'asset_file.isEdited as fileIsEdited',
    'asset_file.updateId as fileUpdateId',
  ])
  ```
- [ ] `asset-job.repository.ts`: add
  ```ts
  @GenerateSql({ params: [], stream: true })
  streamThumbnailCacheFiles() {
    return this.db
      .selectFrom('asset_file')
      .select(['asset_file.assetId', 'asset_file.isEdited', 'asset_file.updateId', 'asset_file.path'])
      .where('asset_file.type', '=', sql.lit(AssetFileType.Thumbnail))
      .stream();
  }

  @GenerateSql({ params: [DummyValue.UUID, false] })
  getThumbnailCacheFile(assetId: string, isEdited: boolean) {
    return this.db
      .selectFrom('asset_file')
      .select(['asset_file.updateId', 'asset_file.path'])
      .where('asset_file.assetId', '=', assetId)
      .where('asset_file.type', '=', sql.lit(AssetFileType.Thumbnail))
      .where('asset_file.isEdited', '=', isEdited)
      .executeTakeFirst();
  }
  ```
  Check how other `stream()` methods in this file are decorated (`@GenerateSql({ params: [], stream: true })` or similar) and copy that exact form.
- [ ] Run the medium tests until green.
- [ ] Run `mise //:sql` from the repo root; commit the regenerated SQL files together with the code.
- [ ] Commit: `feat(thumbnail-cache): repository queries for the cache`.

---

### Task 2: Env configuration and `ThumbnailCacheCore`

**Files:**
- `server/src/dtos/env.dto.ts`
- `server/src/repositories/config.repository.ts`
- `server/test/repositories/config.repository.mock.ts`
- `server/src/cores/thumbnail-cache.core.ts` (new)
- `server/src/cores/thumbnail-cache.core.spec.ts` (new)

**Guidelines:** `CLAUDE.md`; existing pattern `server/src/cores/storage.core.ts` (module-level `mediaLocation`).

**Interfaces:**
- Consumes: `StorageRepository` (`checkFileExists`, `copyFile`, `rename`, `unlink`, `mkdirSync`, `readdir`, `checkDiskUsage`), `AssetJobRepository.getThumbnailCacheFile(assetId, isEdited)` from Task 1 (mock it in tests), `LoggingRepository`.
- Produces:
  ```ts
  // EnvData
  storage: { ignoreMountCheckErrors: boolean; mediaLocation?: string;
             thumbnailCache: { location?: string; minFreeBytes: number } };

  // server/src/cores/thumbnail-cache.core.ts
  export type ThumbnailCacheFile = { assetId: string; isEdited: boolean; updateId: string; path: string };
  export const THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS = 4;
  export const THUMBNAIL_CACHE_FILE_REGEX: RegExp; // /^[0-9a-f-]{36}_thumbnail(_edited)?_[0-9a-f-]{36}\.[a-z0-9]+$/i
  export const THUMBNAIL_CACHE_TMP_REGEX: RegExp;  // /\.tmp-[0-9a-f]{8}$/
  export class ThumbnailCacheCore {
    constructor(storageRepository: StorageRepository, assetJobRepository: AssetJobRepository, logger: LoggingRepository);
    static enable(root: string, minFreeBytes: number): void;
    static disable(): void;
    static reset(): void;               // tests: disable + clear in-flight state + warn flag
    static isEnabled(): boolean;
    static getRoot(): string | undefined;
    static getCachePath(root: string, file: ThumbnailCacheFile): string;
    resolve(file: ThumbnailCacheFile): Promise<string>;           // cached path on hit, file.path otherwise
    copy(file: ThumbnailCacheFile): Promise<boolean>;             // guarded copy, true if a file was written
    replace(assetId: string, isEdited: boolean): Promise<void>;   // delete copies, then copy current version
  }
  ```

**Acceptance criteria / Tests:**

- [ ] Env parsing: given `IMMICH_THUMBNAIL_CACHE_LOCATION=/cache` and no min-free variable, when `ConfigRepository.getEnv()` is built, then `storage.thumbnailCache` is `{ location: '/cache', minFreeBytes: 5 * 1024 ** 3 }`; given `IMMICH_THUMBNAIL_CACHE_MIN_FREE=2`, then `minFreeBytes` is `2 * 1024 ** 3`; given a relative path, then env validation fails like other `absolutePath` variables. (Add to `server/src/repositories/config.repository.spec.ts` next to existing env tests.)
- [ ] `getCachePath`: given root `/cache` and file `{ assetId: 'abcd1234-…', isEdited: false, updateId: 'u-uuid', path: '/data/thumbs/x/ab/cd/abcd…_thumbnail.webp' }`, then the result is `/cache/ab/cd/abcd1234-…_thumbnail_u-uuid.webp`; with `isEdited: true`, the name contains `_thumbnail_edited_`. The basename matches `THUMBNAIL_CACHE_FILE_REGEX`.
- [ ] Disabled: given the core is not enabled, when `resolve(file)` is called, then it returns `file.path` and no storage method is called; `copy` returns `false`; `replace` does nothing. (AC-1)
- [ ] Hit: given enabled and `checkFileExists(cachePath)` resolves `true`, when `resolve(file)`, then it returns the cache path and `copyFile` is not called. (AC-2)
- [ ] Miss: given enabled and `checkFileExists` resolves `false`, and `copyFile` returns a promise that has not resolved yet, when `resolve(file)` is awaited, then it returns `file.path` before `copyFile` resolves. (AC-3)
- [ ] Duplicate miss: given two `resolve` calls for the same file while the first copy is still pending, then `copyFile` is called once. (AC-3)
- [ ] Concurrency cap: given four different files with pending copies, when a fifth miss happens, then `copyFile` is not called for the fifth. After one copy resolves, a new miss is copied again. (AC-3)
- [ ] Atomic copy: given enabled with enough space, when `copy(file)`, then `mkdirSync` is called with the cache folder, `copyFile(file.path, <cachePath>.tmp-<8 hex>)`, then `rename(tmp, cachePath)`; returns `true`. (AC-13)
- [ ] Copy failure: given `copyFile` rejects, when `copy(file)`, then it returns `false`, tries `unlink(tmp)` (errors ignored), logs a warning, and does not throw. Given three failures within one minute, `logger.warn` is called once (use `vitest.useFakeTimers()`). (D-8)
- [ ] Free-space guard: given `checkDiskUsage(root)` returns `available` below `minFreeBytes`, when `copy` is called twice, then `copyFile` is never called and `logger.warn` is called exactly once; given space recovers and later drops again, the warning is logged again once. (AC-7)
- [ ] Replace: given enabled and `readdir('/cache/ab/cd')` returns `[<id>_thumbnail_old.webp, <id>_thumbnail_edited_x.webp, <otherId>_thumbnail_y.webp, foreign.txt]`, when `replace(id, false)`, then only `<id>_thumbnail_old.webp` is unlinked, then `getThumbnailCacheFile(id, false)` is called and its result copied; when `copy` fails, no copy exists (the old one is already deleted). Given `readdir` rejects with ENOENT, `replace` still looks up and copies. Given `getThumbnailCacheFile` returns `undefined`, nothing is copied. `replace` never throws. (AC-5)

**Implementation steps:**

- [ ] `server/src/dtos/env.dto.ts`: next to `IMMICH_MEDIA_LOCATION` add
  ```ts
  IMMICH_THUMBNAIL_CACHE_LOCATION: absolutePath,
  IMMICH_THUMBNAIL_CACHE_MIN_FREE: z.coerce.number().int().min(0).optional(),
  ```
- [ ] `server/src/repositories/config.repository.ts`: extend `EnvData.storage` with `thumbnailCache: { location?: string; minFreeBytes: number }` and map it:
  ```ts
  thumbnailCache: {
    location: dto.IMMICH_THUMBNAIL_CACHE_LOCATION,
    minFreeBytes: (dto.IMMICH_THUMBNAIL_CACHE_MIN_FREE ?? 5) * 1024 ** 3,
  },
  ```
- [ ] `server/test/repositories/config.repository.mock.ts`: add `thumbnailCache: { minFreeBytes: 5 * 1024 ** 3 }` to `storage`.
- [ ] Write the env tests, run `pnpm vitest --config test/vitest.config.mjs --run src/repositories/config.repository.spec.ts`, see them fail, then pass after the two edits above.
- [ ] Write `thumbnail-cache.core.spec.ts` with all scenarios above. Build the core with `newStorageRepositoryMock()` (from `test/repositories/storage.repository.mock.ts`), a mocked `AssetJobRepository` (`{ getThumbnailCacheFile: vitest.fn() }` cast via `as unknown as AssetJobRepository`) and the logger mock from `getMocks()` in `test/utils.ts` (`getMocks().logger`). Call `ThumbnailCacheCore.reset()` in `beforeEach`. Run it; it fails (file missing).
- [ ] Create `server/src/cores/thumbnail-cache.core.ts`:
  ```ts
  import { randomBytes } from 'node:crypto';
  import { basename, dirname, extname, join } from 'node:path';

  type State = { root?: string; minFreeBytes: number; inFlight: Set<string>; lowSpaceWarned: boolean };
  const state: State = { minFreeBytes: 0, inFlight: new Set(), lowSpaceWarned: false };

  export class ThumbnailCacheCore {
    constructor(
      private storageRepository: StorageRepository,
      private assetJobRepository: AssetJobRepository,
      private logger: LoggingRepository,
    ) {}

    static enable(root: string, minFreeBytes: number) { state.root = root; state.minFreeBytes = minFreeBytes; }
    static disable() { state.root = undefined; }
    static reset() { state.root = undefined; state.minFreeBytes = 0; state.inFlight.clear(); state.lowSpaceWarned = false; }
    static isEnabled() { return state.root !== undefined; }
    static getRoot() { return state.root; }

    static getCachePath(root: string, { assetId, isEdited, updateId, path }: ThumbnailCacheFile) {
      const name = `${assetId}_thumbnail${isEdited ? '_edited' : ''}_${updateId}${extname(path)}`;
      return join(root, assetId.slice(0, 2), assetId.slice(2, 4), name);
    }

    async resolve(file: ThumbnailCacheFile): Promise<string> {
      const root = state.root;
      if (!root) return file.path;
      const cachePath = ThumbnailCacheCore.getCachePath(root, file);
      try {
        if (await this.storageRepository.checkFileExists(cachePath)) {
          this.logger.debug(`Thumbnail cache hit ${file.assetId}`);
          return cachePath;
        }
      } catch (error) {
        warnRateLimited(this.logger, `Thumbnail cache lookup failed for ${file.assetId}: ${error}`);
        return file.path;
      }
      this.logger.debug(`Thumbnail cache miss ${file.assetId}`);
      if (!state.inFlight.has(cachePath) && state.inFlight.size < THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS) {
        state.inFlight.add(cachePath);
        void this.copy(file).finally(() => state.inFlight.delete(cachePath));
      }
      return file.path;
    }
  ```
  Add a module-level helper `warnRateLimited(logger, message)` that logs at most one warning per 60 s (keep `lastWarnAt` in `state`; `reset()` clears it); use it for every per-request or per-copy failure (D-8 "rate-limited"). The free-space warning uses its own once-flag below.

  `copy(file)`: return `false` if disabled; `checkDiskUsage(root)` → if `available < state.minFreeBytes`, warn once (set `lowSpaceWarned`), return `false`; else reset `lowSpaceWarned = false`. Then `mkdirSync(dirname(cachePath))`, `tmp = \`${cachePath}.tmp-${randomBytes(4).toString('hex')}\``, `copyFile(file.path, tmp)`, `rename(tmp, cachePath)`, return `true`. Wrap everything in try/catch: on error `unlink(tmp).catch(() => {})` if `tmp` was set, `warnRateLimited(...)`, return `false`. Note `inFlight` counts as the concurrency limit (its size is the number of running fills); `copy` called directly by `replace` and the sync job does not use `inFlight`.

  `replace(assetId, isEdited)`: return if disabled. Folder = `join(root, assetId.slice(0,2), assetId.slice(2,4))`. Build `const own = new RegExp(\`^${assetId}_thumbnail${isEdited ? '_edited' : ''}_[0-9a-f-]{36}\\.[a-z0-9]+$\`, 'i')`. `readdir(folder)` (catch → `[]`), `unlink(join(folder, name))` for every name matching `own` (errors logged, ignored). Then `const row = await this.assetJobRepository.getThumbnailCacheFile(assetId, isEdited)`; if `row`, `await this.copy({ assetId, isEdited, updateId: row.updateId, path: row.path })`. Whole method in try/catch → `logger.warn`, never throws.
- [ ] Run the core spec until green. Run `pnpm vitest --config test/vitest.config.mjs --run src/cores` to make sure `storage.core.spec.ts` still passes.
- [ ] Commit: `feat(thumbnail-cache): env config and cache core`.

---

### Task 3: Read path in `viewThumbnail()`

**Files:**
- `server/src/services/asset-media.service.ts`
- `server/src/services/asset-media.service.spec.ts`

**Guidelines:** `CLAUDE.md`; spec Boundary NEVER "Read the cache outside `viewThumbnail()` or before its access check".

**Interfaces:**
- Consumes: `ThumbnailCacheCore` (`constructor`, `resolve`, static `enable`/`reset`) from Task 2; `getForThumbnail` fields `fileIsEdited`, `fileUpdateId` from Task 1.
- Produces: nothing new for later tasks.

**Acceptance criteria / Tests:** (in the existing `describe('viewThumbnail')` block; add `ThumbnailCacheCore.reset()` to the file's `beforeEach`)

- [ ] Disabled: given the cache is not enabled and a thumbnail row with `fileUpdateId`, when `viewThumbnail(auth, id, { size: THUMBNAIL })`, then the response `path` is the stored path and `mocks.storage.checkFileExists` is not called. (AC-1)
- [ ] Hit: given `ThumbnailCacheCore.enable('/cache', 0)`, access granted, `getForThumbnail` returns `{ path: '/data/thumbs/u/ab/cd/<id>_thumbnail.webp', fileIsEdited: false, fileUpdateId: '<uuid>', … }` and `mocks.storage.checkFileExists` resolves `true`, then the `ImmichFileResponse.path` is `/cache/ab/cd/<id>_thumbnail_<uuid>.webp`, while `fileName` and `contentType` are unchanged (derived from the stored path). (AC-2)
- [ ] Miss: same but `checkFileExists` resolves `false`, then `path` is the stored path. (AC-3)
- [ ] Access denied: given the cache is enabled and no access, when `viewThumbnail` rejects, then `mocks.asset.getForThumbnail` and `mocks.storage.checkFileExists` are not called. (AC-4)
- [ ] Preview bypass: given the cache is enabled and `size: PREVIEW`, then `checkFileExists` is not called and the stored path is returned. Same for `FULLSIZE` when a fullsize file exists. (AC-6)
- [ ] Missing `fileUpdateId` (e.g. the row came back via fallback without a file id): stored path returned, cache not touched.
- [ ] All existing `viewThumbnail` tests still pass unchanged.

**Implementation steps:**

- [ ] Write the tests; run `pnpm vitest --config test/vitest.config.mjs --run src/services/asset-media.service.spec.ts`; the new ones fail.
- [ ] In `asset-media.service.ts` `viewThumbnail()`: destructure `fileIsEdited` and `fileUpdateId` from `getForThumbnail`. Right before `return new ImmichFileResponse(...)` add:
  ```ts
  const servedPath =
    size === AssetFileType.Thumbnail && fileUpdateId
      ? await new ThumbnailCacheCore(this.storageRepository, this.assetJobRepository, this.logger).resolve({
          assetId: id,
          isEdited: !!fileIsEdited,
          updateId: fileUpdateId,
          path,
        })
      : path;
  ```
  and pass `path: servedPath` to `ImmichFileResponse`; keep `fileName` and `contentType` computed from `path`. Do not touch the access check or anything before it.
- [ ] Run the spec until green.
- [ ] Commit: `feat(thumbnail-cache): serve cached thumbnails in viewThumbnail`.

---

### Task 4: Write-through and replace in `syncFiles()`

**Files:**
- `server/src/services/media.service.ts`
- `server/src/services/media.service.spec.ts`

**Guidelines:** `CLAUDE.md`; spec Boundary ASK FIRST "changing the upsert behaviour of `syncFiles()`" and "a code path that rewrites thumbnail files without going through `syncFiles()`".

**Interfaces:**
- Consumes: `ThumbnailCacheCore.replace(assetId, isEdited)` from Task 2.
- Produces: nothing new.

**Acceptance criteria / Tests:** (in `describe('syncFiles')` at `media.service.spec.ts:4057`, or the `handleGenerateThumbnails` block where `syncFiles` is exercised; add `ThumbnailCacheCore.reset()` to `beforeEach`)

- [ ] Unchanged row: given the cache is enabled, an asset whose existing thumbnail file has the same path and flags as the newly generated one (so `upsertFiles` is not called), when `handleGenerateThumbnails` runs, then `replace` is invoked for `(assetId, false)` (observe via `mocks.storage.readdir` called with the cache folder and `mocks.assetJob.getThumbnailCacheFile` called with `(assetId, false)`). (AC-5)
- [ ] Changed row: given a new thumbnail path, then `upsertFiles` is called first and `getThumbnailCacheFile` afterwards (check call order with `mock.invocationCallOrder`). (AC-5)
- [ ] Edited thumbnail: when `handleAssetEditThumbnailGeneration` produces an edited thumbnail, then `getThumbnailCacheFile` is called with `(assetId, true)`.
- [ ] Preview/fullsize only: files of other types never trigger `replace`. (AC-6)
- [ ] Disabled: given the cache is not enabled, `mocks.storage.readdir` and `getThumbnailCacheFile` are not called. (AC-1)
- [ ] Failing replace: given `getThumbnailCacheFile` rejects, the thumbnail job still returns `JobStatus.Success`.

**Implementation steps:**

- [ ] Write the tests; run `pnpm vitest --config test/vitest.config.mjs --run src/services/media.service.spec.ts`; the new ones fail.
- [ ] In `MediaService.syncFiles()` add, after the `if (toUpsert.length > 0) { await this.assetRepository.upsertFiles(toUpsert); }` block and before old files are deleted:
  ```ts
  if (ThumbnailCacheCore.isEnabled()) {
    const thumbnailCache = new ThumbnailCacheCore(this.storageRepository, this.assetJobRepository, this.logger);
    for (const file of newFiles) {
      if (file.type === AssetFileType.Thumbnail) {
        await thumbnailCache.replace(file.assetId, file.isEdited);
      }
    }
  }
  ```
  Keep it a single block so it is one conflict point on rebases. `replace` never throws (Task 2).
- [ ] Search for other writers: `grep -rn "AssetFileType.Thumbnail" server/src/services` and `grep -rn "generateThumbnail(" server/src/services`. If any path writes a thumbnail file without ending in `syncFiles()`, STOP and ask the user (Boundary ASK FIRST).
- [ ] Run the spec until green.
- [ ] Commit: `feat(thumbnail-cache): refresh cached thumbnail on regeneration`.

---

### Task 5: `ThumbnailCacheService`, sync job, bootstrap and nightly queuing

**Files:**
- `server/src/enum.ts`
- `server/src/types.ts`
- `server/src/services/thumbnail-cache.service.ts` (new)
- `server/src/services/thumbnail-cache.service.spec.ts` (new)
- `server/src/services/index.ts`
- `server/src/services/queue.service.ts`, `server/src/services/queue.service.spec.ts`
- regenerated: `open-api/immich-openapi-specs.json`, `open-api/typescript-sdk/**`, `mobile/openapi/**`

**Guidelines:** `CLAUDE.md` ("API changes are additive only", `check-openapi`); patterns: `VersionService.onBootstrap` (`tryLock`), `TranscodingService` (`@OnJob` on `BackgroundTask`), `QueueService.handleNightlyJobs`.

**Interfaces:**
- Consumes: `ThumbnailCacheCore` (all statics, `copy`, `getCachePath`, regexes) from Task 2; `AssetJobRepository.streamThumbnailCacheFiles()` from Task 1; `EnvData.storage.thumbnailCache` from Task 2; `StorageCore.getMediaLocation()`.
- Produces:
  ```ts
  JobName.ThumbnailCacheSync = 'ThumbnailCacheSync'
  DatabaseLock.ThumbnailCacheSync = 860
  // JobItem: | { name: JobName.ThumbnailCacheSync; data?: IBaseJob }
  export class ThumbnailCacheService extends BaseService {
    onBootstrap(): Promise<void>;                 // all workers
    onBootstrapQueueSync(): Promise<void>;        // microservices only
    handleThumbnailCacheSync(): Promise<JobStatus>;
  }
  ```

**Acceptance criteria / Tests:** (`thumbnail-cache.service.spec.ts` uses `newTestService(ThumbnailCacheService)`, `ThumbnailCacheCore.reset()` and `StorageCore.setMediaLocation('/data')` in `beforeEach`; set the env via `mocks.config.getEnv.mockReturnValue(mockEnvData({ storage: { ignoreMountCheckErrors: false, thumbnailCache: { location: '/cache', minFreeBytes: 0 } } }))`)

- [ ] Unset: given `thumbnailCache.location` undefined, when `onBootstrap()`, then `mkdirSync` is not called, the core stays disabled, and `onBootstrapQueueSync()` queues nothing. (AC-1)
- [ ] Valid: given `/cache`, `mkdirSync`, `createFile` and `unlink` succeed, when `onBootstrap()`, then the test file `/cache/.immich-thumbnail-cache-check` is written and removed, `ThumbnailCacheCore.isEnabled()` is `true`, and `logger.log` is called with `Thumbnail cache enabled at /cache`. (AC-12)
- [ ] Broken: given `createFile` rejects, when `onBootstrap()`, then it resolves (does not throw), `logger.error` is called once, and the core is disabled. (AC-8)
- [ ] Overlap: with media location `/data`, each of `/data`, `/data/thumbs/cache` and `/` as cache location disables the cache and logs an error; `/datacache` (prefix but not a sub-path) is allowed. (AC-9)
- [ ] Bootstrap queuing: given the cache is enabled and `mocks.database.tryLock` resolves `true`, when `onBootstrapQueueSync()`, then `mocks.job.queue` is called with `{ name: JobName.ThumbnailCacheSync }`; with `tryLock` `false` or the cache disabled, nothing is queued. (AC-11)
- [ ] Nightly: in `queue.service.spec.ts`, given `ThumbnailCacheCore.enable('/cache', 0)`, then `handleNightlyJobs()` queues `{ name: JobName.ThumbnailCacheSync }` in addition to the existing list; the existing test (cache disabled) keeps the exact old list. (AC-11)
- [ ] Sync disabled: `handleThumbnailCacheSync()` returns `JobStatus.Skipped` when the core is disabled.
- [ ] Sync copies missing: given the stream yields rows A (cache file exists) and B (missing), then `copyFile` is called only for B and the job logs `copied 1`. (AC-10)
- [ ] Sync prunes: given `storage.walk` yields `[/cache/ab/cd/<A>_thumbnail_<currentUpdateId>.webp, /cache/ab/cd/<A>_thumbnail_<oldUpdateId>.webp, /cache/ef/gh/<deletedAsset>_thumbnail_<x>.webp, /cache/ab/cd/notes.txt, /cache/ab/cd/<B>_thumbnail_<u>.webp.tmp-0a1b2c3d (mtime 2 h ago), /cache/ab/cd/<C>_thumbnail_<u>.webp.tmp-0a1b2c3d (mtime 5 min ago)]`, then exactly the old-version file, the deleted-asset file and the 2-hour-old tmp file are unlinked; `notes.txt`, the current file and the fresh tmp file are kept; the job logs `pruned 3`. (AC-10, Boundary NEVER)
- [ ] Prune never leaves the root: every `unlink` argument starts with `/cache/`.
- [ ] Free space: given `checkDiskUsage` below `minFreeBytes`, the sync job copies nothing and still prunes. (AC-7)
- [ ] `mise //:open-api` regenerated; CI `check-openapi` green (only an added enum value). (AC-14)

**Implementation steps:**

- [ ] `server/src/enum.ts`: add `ThumbnailCacheSync = 'ThumbnailCacheSync',` to `JobName` (append after the last housekeeping entry, keep the existing order otherwise) and `ThumbnailCacheSync = 860,` to `DatabaseLock`.
- [ ] `server/src/types.ts`: add `| { name: JobName.ThumbnailCacheSync; data?: IBaseJob }` to `JobItem` next to `VersionCheck`.
- [ ] Write `thumbnail-cache.service.spec.ts` and the nightly test; run them; they fail.
- [ ] Create `server/src/services/thumbnail-cache.service.ts`:
  ```ts
  @Injectable()
  export class ThumbnailCacheService extends BaseService {
    @OnEvent({ name: 'AppBootstrap' })
    async onBootstrap() {
      const { location, minFreeBytes } = this.configRepository.getEnv().storage.thumbnailCache;
      ThumbnailCacheCore.disable();
      if (!location) return;

      const root = resolve(location);
      const media = resolve(StorageCore.getMediaLocation());
      const inside = (a: string, b: string) => a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`);
      if (inside(root, media) || inside(media, root)) {
        this.logger.error(`Thumbnail cache disabled: ${root} overlaps the media location ${media}`);
        return;
      }

      const probe = join(root, '.immich-thumbnail-cache-check');
      try {
        this.storageRepository.mkdirSync(root);
        await this.storageRepository.createOrOverwriteFile(probe, Buffer.from('ok'));
        await this.storageRepository.unlink(probe);
      } catch (error) {
        this.logger.error(`Thumbnail cache disabled: ${root} is not writable: ${error}`);
        return;
      }

      ThumbnailCacheCore.enable(root, minFreeBytes);
      this.logger.log(`Thumbnail cache enabled at ${root}`);
    }

    @OnEvent({ name: 'AppBootstrap', workers: [ImmichWorker.Microservices], priority: 10 })
    async onBootstrapQueueSync() {
      if (!ThumbnailCacheCore.isEnabled()) return;
      if (await this.databaseRepository.tryLock(DatabaseLock.ThumbnailCacheSync)) {
        await this.jobRepository.queue({ name: JobName.ThumbnailCacheSync });
      }
    }

    @OnJob({ name: JobName.ThumbnailCacheSync, queue: QueueName.BackgroundTask })
    async handleThumbnailCacheSync(): Promise<JobStatus> { /* see next step */ }
  }
  ```
  `onBootstrap` has the default priority `0`, which runs after `StorageService` (`-195`) set the media location and after `JobService` (`-190`). `onBootstrapQueueSync` uses priority `10` so it runs after `onBootstrap` in the same worker. Use the storage method that exists for writing a small file (`createOrOverwriteFile` per `storage.repository.ts:86`); adjust the test mocks to the same method.
- [ ] Implement `handleThumbnailCacheSync()`:
  1. `const root = ThumbnailCacheCore.getRoot(); if (!root) return JobStatus.Skipped;`
  2. `const core = new ThumbnailCacheCore(this.storageRepository, this.assetJobRepository, this.logger);`
  3. `const expected = new Set<string>(); let copied = 0;` For each row of `this.assetJobRepository.streamThumbnailCacheFiles()`: `const cachePath = ThumbnailCacheCore.getCachePath(root, row); expected.add(cachePath); if (!(await this.storageRepository.checkFileExists(cachePath)) && (await core.copy(row))) copied++;` Process sequentially (the Storage Box is the bottleneck; sequential copying is the throttle).
  4. Prune: `let pruned = 0; for await (const batch of this.storageRepository.walk({ pathsToCrawl: [root], includeHidden: false, exclusionPatterns: [], take: 1000 }))` — for each `file` in `batch`: skip unless `file.startsWith(root + '/')`; `const name = basename(file)`; if `THUMBNAIL_CACHE_TMP_REGEX.test(name)` → `stat(file)`, unlink if `Date.now() - mtimeMs > 60 * 60 * 1000`; else if `THUMBNAIL_CACHE_FILE_REGEX.test(name) && !expected.has(file)` → unlink; else keep. Count unlinks; log and continue on errors. `WalkOptionsDto` is `{ pathsToCrawl: string[]; includeHidden?: boolean; exclusionPatterns?: string[]; take: number }`; `walk` turns each folder into a recursive glob via `asGlob`.
  5. `await this.storageRepository.removeEmptyDirs(root);` (errors logged).
  6. `this.logger.log(\`Thumbnail cache sync: copied ${copied}, pruned ${pruned}\`); return JobStatus.Success;`
- [ ] `server/src/services/index.ts`: import and add `ThumbnailCacheService` to `services` (alphabetical position, after `TelemetryService`/before `TimelineService` as the list order allows).
- [ ] `server/src/services/queue.service.ts` `handleNightlyJobs()`: before `await this.jobRepository.queueAll(jobs);` add
  ```ts
  if (ThumbnailCacheCore.isEnabled()) {
    jobs.push({ name: JobName.ThumbnailCacheSync });
  }
  ```
- [ ] If TypeScript complains about exhaustive job maps (e.g. a `Record<JobName, …>` or a switch over `JobName` used for queue mapping or telemetry), add the new value there with the `BackgroundTask` queue, following the `VersionCheck` entry.
- [ ] Run `pnpm vitest --config test/vitest.config.mjs --run src/services/thumbnail-cache.service.spec.ts src/services/queue.service.spec.ts` until green; then the full unit suite `pnpm vitest --config test/vitest.config.mjs --run`.
- [ ] Run `mise //:open-api` from the repo root; commit the regenerated OpenAPI spec, TypeScript SDK and Dart client. Verify the OpenAPI diff only adds `ThumbnailCacheSync` to the `JobName` enum: `git diff --stat open-api mobile/openapi`.
- [ ] Commit: `feat(thumbnail-cache): sync job and bootstrap validation`.

---

### Task 6: Docs, manual verification, Definition of Done

**Files:**
- `docs/fork/README.md`

**Guidelines:** `CLAUDE.md` Definition of Done; `docs/fork/development.md`.

**Interfaces:**
- Consumes: everything above.
- Produces: the PR.

**Acceptance criteria / Tests:**

- [ ] `docs/fork/README.md` "Features" lists "Thumbnail SSD cache" (fork-only) with a short description and a deployment note: mount an SSD folder into the `immich-server` container (e.g. `- /mnt/ssd/immich-thumb-cache:/thumb-cache`), set `IMMICH_THUMBNAIL_CACHE_LOCATION=/thumb-cache`, optional `IMMICH_THUMBNAIL_CACHE_MIN_FREE` (GB, default 5); the cache is rebuildable and not part of backups. No real server values. Check: `grep -c IMMICH_THUMBNAIL_CACHE_LOCATION docs/fork/README.md` ≥ 1. (AC-16)
- [ ] Manual in `mise dev` with `IMMICH_THUMBNAIL_CACHE_LOCATION` pointing to a writable folder outside the media location (add to the dev env file used by `mise dev`, do not commit it):
  - server log shows `Thumbnail cache enabled at <path>` and, after the startup job, `Thumbnail cache sync: copied N, pruned 0`; (AC-12)
  - `find <cache> -name '*_thumbnail_*' | wc -l` equals the number of thumbnail rows; (AC-10)
  - with `IMMICH_LOG_LEVEL=debug`, scrolling the timeline logs `Thumbnail cache hit`; (AC-2)
  - rotate an image in the web UI → the grid shows the rotated thumbnail, and the cache folder holds exactly one file for that asset; (AC-5)
  - set the location to a non-writable folder (`chmod 500`) → server starts, logs one error, grid works. (AC-8)
- [ ] `mise //server:checklist` passes. (AC-15)
- [ ] `mise //server:format-fix` leaves `git status --porcelain` empty. (AC-15)
- [ ] `git diff main --stat -- server/src/schema` is empty; after `mise //:open-api` and `mise //:sql`, `git status --porcelain` is empty. (AC-14)
- [ ] PR opened against `noahzuch/immich` `main` with the title from Global Constraints and a what/why/how-tested description including the manual check results; CI green incl. `check-openapi` and the mobile Dart client checks. (AC-15)

**Implementation steps:**

- [ ] Replace "None yet." in `docs/fork/README.md` "Features" with the feature line and add the deployment note below it.
- [ ] Run the manual checks above and note the results for the PR description.
- [ ] Run the DoD commands; fix anything they report.
- [ ] Commit: `docs(fork): document thumbnail SSD cache`. Push the branch and open the PR (ask the user before pushing).

---

## Post-implementation rework (D-19)

After the tasks above were implemented and reviewed, the architecture was reworked (journal D-19, F-20):
`ThumbnailCacheCore` (Task 2) and the `MediaService.syncFiles()` hook (Task 4) were removed. All cache writes and
their state now live as instance fields in `ThumbnailCacheService` (microservices worker): bootstrap validation and
sync queuing, the `ThumbnailCacheRequest` server event handler (copy on miss), a `JobSuccess` handler (refresh after
`AssetGenerateThumbnails` / `AssetEditThumbnailGeneration`), and the sync job. `viewThumbnail()` only reads via
`getCachedThumbnailPath()` in `server/src/utils/thumbnail-cache.ts` (pure helpers, no state) and reports misses with
`websocketRepository.serverSend('ThumbnailCacheRequest', …)`. The spec (`spec.html`) is the source of truth.

Later (D-22): the `ThumbnailCacheSync` BullMQ job was replaced by `ThumbnailCacheService.sync()` on the service's
own cron (`CronJob.ThumbnailCacheSync` at the nightly start time, plus one run at startup, behind
`DatabaseLock.ThumbnailCacheSync`), because a new `JobName` value fails CI `check-openapi`. `QueueService` is no
longer touched and the public API is unchanged.
