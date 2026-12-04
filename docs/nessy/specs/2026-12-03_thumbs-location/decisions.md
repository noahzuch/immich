# Decision Journal — Separate storage location for thumbnails only

## Journal

F-1: [verified] Goal stated by user: store only the small grid thumbnails on a separate location (Hetzner
local SSD, limited capacity), while the larger preview ("lowres" detail-page) variants stay on the main
storage. (Source: user request, 2026-12-03)

F-2: [verified] Upstream writes all derived images of an asset into ONE folder:
`<media>/thumbs/<ownerId>/<id[0:2]>/<id[2:4]>/<assetId>_<type>[_edited].<format>`, with type in
{thumbnail, preview, fullsize}; person face crops (`<personGroupId>.jpeg`) also land in `thumbs/`.
The only way upstream "moves thumbnails" is mounting the whole `thumbs/` folder elsewhere, which takes
previews and fullsize along. (Source: `server/src/cores/storage.core.ts` `getImagePath`,
`getPersonThumbnailPath`, `getBaseFolder` on main 04cef6901)

F-3: [verified] Base folders are derived as `join(mediaLocation, StorageFolder)`; `StorageFolder` enum =
encoded-video, library, upload, profile, thumbs, backups. Each base folder carries a `.immich` marker file
checked at startup (`storage.service.ts`, `utils/maintenance.ts`); `integrity.service.ts` crawls
`thumbs/` for orphans. (Source: code on main 04cef6901)

F-4: [verified] Paths of derived files are stored as absolute paths in `asset_file.path`; moves go
through `StorageCore.moveFile`, which updates the DB row. So existing files keep working wherever they
are as long as the stored path resolves. (Source: `storage.core.ts` `moveFile` / `savePath`)

F-5: [assumed] Size ratio: a thumbnail (~250 px WebP) is roughly 10–30 KB, a preview (~1440 px JPEG)
roughly 150–500 KB, so thumbnails are ~5–10 % of the derived-image volume. (Source: Immich defaults,
not measured on the user's server; see Q-1)

F-6: [verified] Deployment: Hetzner Cloud server; originals (main `UPLOAD_LOCATION`) on a Hetzner Storage
Box mounted over the network (SMB/CIFS or sshfs); the server's local SSD holds system and database.
Consequence: symlink/mergerfs tricks on the Storage Box side are unreliable, and the Storage Box has
network latency. (Source: user answer, 2026-12-03)

F-7: [verified] Current state: the whole `thumbs/` folder lives on the Storage Box; the timeline grid
loads slowly. Success = grid thumbnails served from the local SSD. (Source: user answer, 2026-12-03)

F-8: [verified] Upstream (current base) still has no option to split thumbnail from preview: both go
through `StorageCore.getImagePath()` into `thumbs/`; mounting `thumbs/` elsewhere (`THUMB_LOCATION`)
moves thumbnail, preview, fullsize and face crops together. Confirmed to the user. (Source: code on
main 04cef6901, `storage.core.ts:124`)

F-9: [verified] All grid thumbnail reads go through one method: `AssetMediaService.viewThumbnail()`
resolves `asset_file.path` and returns an `ImmichFileResponse` with `CacheControl.PrivateWithCache`.
Thumbnails are written in `media.service.ts` (generate, edit paths) and deleted via the asset delete
flow. (Source: `server/src/services/asset-media.service.ts:262-301`, `media.service.ts:149,310,510`)

D-1: [accepted] **The SSD copy is a cache, not the primary location.** Thumbnails keep being written to
`thumbs/` on the Storage Box exactly as today (DB paths unchanged); additionally a copy lives in a local
SSD cache directory, and the grid is served from that copy when present.
- Evaluated: (a) move thumbnails to the SSD as their primary location; (b) keep primary on the Storage
  Box and duplicate onto the SSD as an optional cache.
- Rejected (a): backups would have to cover a second location; DB paths would need migrating.
- Chosen because: backup procedure stays unchanged, no DB migration, losing or wiping the SSD cache is
  harmless (it is rebuildable), and the feature can be switched off by just not configuring it.
  (Source: user, 2026-12-03)

D-2: [accepted] **Build the cache inside Immich (fork server code)**, enabled by a new optional env
variable (working name `IMMICH_THUMBNAIL_CACHE_LOCATION`); unset = upstream behaviour.
- Evaluated: (A) in-app cache hooked into `viewThumbnail()` plus write/delete hooks; (B) reverse-proxy
  HTTP cache on the SSD; (C) kernel FS-Cache (`cachefilesd` + CIFS `fsc`).
- Rejected B: a cache hit bypasses Immich's access check unless keyed per session or guarded by an
  `auth_request` round trip; proxy-specific; invalidation only via URL.
- Rejected C: cannot be restricted to thumbnails; likely still one Storage Box round trip per open
  (Q-2); no sshfs support.
- Chosen because: only option that is thumbnails-only and keeps the existing access check; no DB
  change; small isolated diff. (Source: user, 2026-12-03)

D-3: [superseded-by D-6] **Cache filling: write-through on generation + read-through on miss + throttled
background backfill at every server start** (copies only thumbnails missing on the SSD; existence check
on the SSD is cheap, so repeated starts are quick).
- Evaluated: (1) lazy + startup backfill; (2) lazy only; (3) lazy + admin job on the Jobs page.
- Rejected (2): every photo is slow on first view; old parts of the timeline stay slow.
- Rejected (3): new job/queue enum value = additive API change with OpenAPI/Dart regeneration, web UI
  and en/de strings; much more diff to carry for a single-user benefit.
- Chosen because: whole grid becomes fast soon after enabling without manual action, and no API, UI or
  i18n change. (Source: user, 2026-12-03)

F-10: [verified] VPS local disk: 81.9 GB, single ext4 root partition (81.7 GB) shared by system,
Docker and Postgres; 38 GB available. (Source: user's `parted` output and free-space figure, 2026-12-03)

F-11: [verified] Library size: ~30,000 photos, ~1,300 videos, 138 GiB used in total (originals plus
derived files). (Source: user, 2026-12-03; German thousands separators read as 30.000 / 1.300)

F-12: [assumed] Expected cache size: ~31,300 thumbnails × ~20 KB ≈ 0.6 GB (≈1.6 GB even at 50 KB per
file), i.e. under 5 % of the 38 GB free; a 5× library growth would still fit. (Source: F-5 × F-11,
estimate; see Q-1)

D-4: [accepted] **No eviction; free-space guard.** Before each copy into the cache, check free space on
the cache filesystem; below a configurable minimum (default 5 GB) skip the copy and log a warning once
(not per file). Serving is unaffected (misses fall back to the Storage Box).
- Evaluated: (1) no eviction + free-space guard; (2) size cap with LRU eviction; (3) no limit.
- Rejected (2): needs access tracking and an eviction loop that fights the startup backfill (D-3);
  pointless at ~0.6 GB vs 38 GB free (F-12).
- Rejected (3): the SSD is shared with Postgres and the system (F-10); a runaway cache must never fill it.
- Chosen because: trivial to implement, protects the DB disk. (Source: user, 2026-12-03)

F-13: [verified] `asset_file` has `updatedAt` (maintained by trigger `asset_file_updatedAt`) and an
indexed `updateId`; unique key (assetId, type, isEdited). `AssetRepository.getForThumbnail()` currently
selects only `originalPath`, `originalFileName` and `path`. (Source: `server/src/schema/tables/
asset-file.table.ts`, `server/src/repositories/asset.repository.ts:1193` on main)

D-5: [superseded-by D-10] **Versioned cache file names.** Cache file = `<cacheRoot>/<ownerId>/<ab>/<cd>/
<assetId>_thumbnail[_edited]_<updateId>.webp` (format extension as stored). `getForThumbnail()` selects
`asset_file.updateId` additionally (query change only, no schema change). A regenerated thumbnail gets a
new name → miss → fresh copy. The sync pass deletes cache files that match no current row (old versions,
deleted assets), so no delete hooks are needed.
- Evaluated: (1) version (`updateId`) in the cache file name; (2) hooks on every write/delete path.
- Rejected (2): every write/delete path must be hooked; an upstream upgrade adding a new path silently
  reintroduces stale thumbnails.
- Chosen because: stale copies impossible as long as Q-3 holds. (Source: user, 2026-12-03)

F-14: [verified] Upstream job system: BullMQ queues (`QueueName` enum, 19 queues) and jobs (`JobName`
enum), handlers declared with `@OnJob({ name, queue })`. Both enums are part of the OpenAPI spec.
(Source: `server/src/enum.ts:852`, `open-api/immich-openapi-specs.json` schemas `JobName`, `QueueName`)

F-15: [verified] Two styles of background work exist upstream:
(a) **Admin-visible queues** with a card on Administration → Job Queues (counts, pause, "Missing"/"All"
buttons): thumbnailGeneration, metadataExtraction, library, sidecar, smartSearch, duplicateDetection,
faceDetection, facialRecognition, ocr, videoConversion, storageTemplateMigration, migration. Each needs
`QueueName` + `JobName` values, an entry in `web/src/routes/admin/queues/QueuePanel.svelte` and i18n.
(b) **Housekeeping on the `BackgroundTask` queue** (no card on the Job Queues page, cannot be paused,
only a concurrency setting in Job settings): FileDelete, AssetDelete(Check), PersonCleanup,
MemoryCleanup, SessionCleanup, TagCleanup, UserSyncUsage, VersionCheck, HlsSessionCleanup, … These are
queued by `QueueService.handleNightlyJobs()` (toggles under Settings → Nightly tasks) or by events.
Startup work uses `@OnEvent({ name: 'AppBootstrap', workers: [ImmichWorker.Microservices] })`, guarded by
a `databaseRepository.tryLock(DatabaseLock.X)` when only one instance may run it (e.g. VersionService).
(Source: `queue.service.ts:267-305`, `version.service.ts:40`, `QueuePanel.svelte`,
`web/src/lib/services/queue.service.ts:225` on main)

D-6: [superseded-by D-22] **Cache sync runs as an upstream-style housekeeping job** (supersedes D-3's "plain startup
routine, no API change" part; write-through and read-through from D-3 stay). New `JobName`
`ThumbnailCacheSync` on the existing `BackgroundTask` queue: copies thumbnails missing in the cache and
deletes cache files matching no current `asset_file` row (D-5). Queued (a) on `AppBootstrap` by the
microservices worker behind a `DatabaseLock` (pattern of `VersionService`) and (b) nightly from
`QueueService.handleNightlyJobs()` — both only when the cache is configured. No new nightly-task
toggle (that would be a system-config/API change); the env variable is the switch.
- Evaluated: (1) housekeeping job on `BackgroundTask`; (2) own admin-visible queue with Job Queues card;
  (3) plain startup routine (D-3).
- Rejected (2): new `QueueName` + jobs, `QueuePanel.svelte` card and en/de strings; bigger diff in
  upstream UI files for a maintenance task.
- Rejected (3): not how upstream runs long work (no retries, concurrency control or job visibility).
- Chosen because: matches how upstream does internal maintenance (F-15); only one additive `JobName`
  enum value (OpenAPI + Dart client regenerated, `check-openapi` stays green). (Source: user, 2026-12-03)

F-16: [verified] Reading `updateId` costs no extra query: `viewThumbnail()` already runs
`getForThumbnail()`, which joins `asset_file`; we add one column to its select. Per request the server
keeps today's two DB round trips (access check + lookup) and adds one local `stat` on the SSD. The sync
job reads rows via one streamed, batched query, not one query per thumbnail. Thumbnail generation
persists rows via `assetRepository.upsertFiles()` after writing the files. `StorageRepository` already
offers `checkDiskUsage(folder)`, `copyFile`, `rename`, `checkFileExists`. (Source: `asset.repository.ts:1193`,
`media.service.ts:818`, `storage.repository.ts` on main)

D-7: [accepted] **Fork-isolated feature style.** All logic in a new `server/src/services/
thumbnail-cache.service.ts` (`ThumbnailCacheService`, registered with the other services) with its own
unit tests: cache path mapping from `updateId`, free-space guard, atomic copy (temp file + rename),
read-through copy trigger, the `ThumbnailCacheSync` job handler and its bootstrap/nightly queuing.
Upstream files only get thin wiring: `viewThumbnail()` asks the service for a cached path;
`getForThumbnail()` selects `updateId`; `MediaService` calls the service after `upsertFiles()`;
`QueueService.handleNightlyJobs()` adds the job; new `JobName` / `DatabaseLock` values; env variables in
`env.dto.ts` / `config.repository.ts`; a new streamed query for the job in `asset-job.repository.ts`.
- Evaluated: (1) fork-isolated new service + thin wiring; (2) upstream-style, logic inside
  `StorageCore`, `MediaService`, `AssetMediaService`, `StorageService`, `QueueService`, documented in
  upstream docs (diagram in working.html).
- Rejected (2): ~10 upstream methods with logic inside → more rebase conflicts on every upgrade;
  upstream contribution unlikely for a network-storage-specific feature.
- Chosen because: same behaviour with far fewer and smaller conflict points. (Source: user, 2026-12-03)

D-8: [superseded-by D-18] **Degrade gracefully on cache errors.** At bootstrap `ThumbnailCacheService` creates the
cache folder if missing and performs a test write; on failure it logs one clear error and the process runs
with the cache disabled (all thumbnails from the Storage Box, no sync job queued). Any later failed cache
read or copy falls back to the Storage Box for that request and is logged (rate-limited), never surfaced
to the client as an error.
- Evaluated: (1) degrade gracefully; (2) refuse to start, like upstream's `.immich` marker checks.
- Rejected (2): an optional speed-up must never make the server unavailable.
- Chosen because: consistent with the cache being optional and rebuildable (D-1). (Source: user,
  2026-12-03)

D-9: [accepted] **Detail defaults** (user confirmed a–g, 2026-12-03):
- (a) Cache miss: respond immediately from the Storage Box; start `fill()` without awaiting it in the
  API process. Guards: in-flight `Set` (no duplicate copies), max ~4 concurrent copies (excess misses
  skipped), free-space guard (D-4), all errors caught and logged. Copy to `<final>.tmp-<random>`, then
  atomic `rename`. Lost/skipped copies are covered by the sync job (D-6).
  Rejected alternative: one BullMQ job per miss — Redis round trip per miss and another `JobName`; adds
  nothing the sync job does not already cover.
- (b) Only files of type `thumbnail` (incl. `_edited`, incl. video thumbnails). Not preview, fullsize or
  person face crops.
- (c) No client changes; web, mobile and shared links benefit through the same endpoint.
- (d) Env variables `IMMICH_THUMBNAIL_CACHE_LOCATION` (path; unset = feature off) and
  `IMMICH_THUMBNAIL_CACHE_MIN_FREE` (GB, default 5).
- (e) Tests: unit tests for `ThumbnailCacheService` (hit, miss, guard, stale version, prune, disabled,
  broken folder); medium test for the new streamed query; updated unit test for `viewThumbnail()`.
- (f) Manual verification in `mise dev` with a cache folder.
- (g) Docs: `docs/fork/README.md` feature list + short deployment note (mount SSD folder into the server
  container, set the variable); real deployment config stays on the server.

F-17: [verified] Q-3 is false. `MediaService.syncFiles()` (the common sink of `handleGenerateThumbnails`
and `handleAssetEditThumbnailGeneration`) only calls `upsertFiles()` for a file whose path,
`isProgressive` or `isTransparent` changed. Regenerating a thumbnail with the same path and flags
(rotate, "Regenerate thumbnails → All") rewrites the file on disk but leaves the `asset_file` row — and
therefore `updateId` — untouched. Whenever the row IS written, the `updated_at` BEFORE UPDATE trigger
sets a new `updateId` (also on ON CONFLICT DO UPDATE). (Source: `media.service.ts:156-223,784-822`,
`asset.repository.ts:1039-1060`, `schema/functions.ts:38-50` on main)

## Pre-Mortem (2026-12-03, all mitigations accepted by the user)

D-10: [superseded-by D-19] **Failure mode 1 — stale thumbnail after regeneration under an unchanged row.**
Root cause: F-17 (`syncFiles()` skips the upsert, `updateId` unchanged), so D-5 alone does not prevent
stale copies. Mitigation (supersedes D-5; versioned names stay for path changes and pruning): one hook
in `MediaService.syncFiles()` — the common sink of both thumbnail jobs — calls
`ThumbnailCacheService.replace(file)` for every generated thumbnail, whether or not its row was upserted.
`replace` first deletes every cached copy for that (assetId, isEdited), then copies the new file using
the guarded copy (D-13). A failed copy leaves no copy → miss → fresh file from the Box. This also replaces
the hook placement "after `upsertFiles()`" named in D-7 and spec "Filling the cache".
- Rejected: always upsert the row (changes upstream DB behaviour, bumps `updateId` that mobile sync may
  rely on); stat the Box file on each request (reintroduces the round trip the feature removes).
- Landed as: AC-5 + unit test.

D-11: [accepted] **Failure mode 2 — sync job prunes real thumbnails on the Storage Box.** Root cause:
cache location misconfigured to `thumbs/` or the media location. Mitigation: at bootstrap the cache is
disabled (D-8 path) if the cache location equals, lies inside, or contains the media location; prune
deletes only inside the cache root and only names matching
`<uuid>_thumbnail[_edited]_<uuid>.<ext>` or `*.tmp-*`.
- Landed as: Boundary NEVER + AC-9, AC-10.

D-12: [accepted] **Failure mode 3 — thumbnails visible without permission.** Root cause: cache files
served outside the access-checked endpoint. Mitigation: cache read only inside `viewThumbnail()` after the
unchanged `requireAccess`; no new route, no static serving of the cache folder.
- Landed as: Boundary NEVER + AC-4.

D-13: [accepted] **Failure mode 4 — SSD full stops Postgres.** Root cause: leftover temp files or a copy
path bypassing the free-space guard. Mitigation: write-through, read-through and sync all use one guarded
copy function; the sync job deletes `*.tmp-*` files older than 1 hour.
- Landed as: AC-7, AC-10.

D-14: [accepted] **Failure mode 5 — cache silently stops working after an upstream upgrade.** Root
cause: upstream restructures `viewThumbnail()`, `getForThumbnail()` or `syncFiles()`. Mitigation: unit
tests on the wiring fail on rebase; startup logs "thumbnail cache enabled at <path>"; the sync job logs
copied/pruned counts.
- Landed as: Boundary ALWAYS + AC-12.

## Grounded review (2026-12-03, fresh subagent)

D-15: [accepted] **Clarifications from the grounded review** (derived from earlier decisions, no new
user choice):
- "Enabled" means configured AND passed the startup checks (D-8, D-11). Wherever D-6 says "when the
  cache is configured", the sync job (bootstrap and nightly) is queued only while the cache is enabled.
- The cache folder gets no `.immich` marker and is not part of upstream's marker or integrity checks
  (F-3): by D-11 it can never lie inside the media location, so `integrity.service.ts` never crawls it.
- Per-request hit/miss is logged at debug level (extends D-14's logging), so cache hits can be observed
  in `mise dev`.
- The startup log "thumbnail cache enabled at <path>" (D-14) is written only when the cache is enabled.
- Cache size numbers in the spec are estimates (F-5, F-12, Q-1), marked as such.

## Planning refinements (2026-12-03, found while writing the implementation plan)

F-18: [verified] Upstream services are constructed with the full `BaseService` repository list
(`newTestService` in `server/test/utils.ts` mirrors it); `AssetMediaService` and `MediaService` cannot get
another service injected without changing their constructors and every test that builds them. Shared
non-DI logic upstream lives in "cores" with module-level state (`StorageCore`, `mediaLocation`).
`MediaService.syncFiles()` receives `UpsertFileOptions` (assetId, type, path, isEdited, …) without
`ownerId`. (Source: `base.service.ts:147`, `test/utils.ts:403`, `cores/storage.core.ts`,
`media.service.ts:49,784` on main)

D-16: [superseded-by D-19] **Implementation shape within D-7** (fork-isolated still holds):
- Shared logic (path mapping, guarded copy, read-through `resolve`, `replace`) lives in a new
  `server/src/cores/thumbnail-cache.core.ts` (`ThumbnailCacheCore`) with module-level enabled/root state,
  instantiated cheaply by the calling service with its own repositories. Bootstrap validation, the
  `ThumbnailCacheSync` job and job queuing live in the new `ThumbnailCacheService`. Rationale: F-18; same
  isolation, no constructor changes to upstream services.
- Cache layout drops the owner folder: `<root>/<id[0:2]>/<id[2:4]>/<assetId>_thumbnail[_edited]_
  <updateId>.<ext>` (refines D-5/D-10 naming). Rationale: `syncFiles()` has no `ownerId`, and a cache does
  not need per-owner folders.
- `replace()` looks up the current row (`updateId`, `path`) with one small query after `syncFiles()`
  upserted, so write-through can name the copy (D-10).
- The cache is validated in every worker (API and microservices both read or write it); only the
  microservices worker queues the bootstrap sync job behind the lock (D-6).

D-17: [accepted] **Keep the two-level `ab/cd/` sharding** of the cache layout (D-16), same as upstream's
`StorageCore.getNestedFolder()`.
- Evaluated: (1) two levels (`<root>/ab/cd/…`), consistent with upstream; (2) one level (`<root>/ab/…`,
  256 folders, ~120 files each at the current library size).
- Rejected (2): user prefers consistency with upstream's layout; the estimated ~100 MB folder overhead
  on ext4 (~25,000 mostly single-file folders at ~31,300 thumbnails, calculated, not measured) is
  acceptable against 38 GB free (F-10).
- (Source: user, 2026-12-03)

## Final review (2026-12-03)

F-19: [verified] Node's recursive `fs.mkdirSync(path, { recursive: true })` (used by
`StorageRepository.mkdirSync`) loops forever when `mkdir(child)` returns ENOENT although the parent
exists (e.g. under `/proc`, `/sys`, some FUSE/network mounts). Observed in `mise dev` with
`IMMICH_THUMBNAIL_CACHE_LOCATION=/proc/thumb-cache`: both server processes at 100% CPU, startup never
finished; the try/catch cannot help because the call never returns. (Source: Task 6 manual test,
final whole-branch review)

D-18: [accepted] **Degrade gracefully; the cache folder must already exist** (supersedes D-8). At
bootstrap `ThumbnailCacheService` does NOT create the cache root. If the root does not exist or is not a
directory, or the test write fails, it logs one clear error and the process runs with the cache disabled
(all thumbnails from the Storage Box, no sync job queued). Any later failed cache read or copy falls back
to the Storage Box for that request and is logged (rate-limited), never surfaced to the client. The
`ab/cd` subfolders below a validated root are still created on demand.
- Evaluated: (1) require the folder to exist, no mkdir of the root; (2) create only the last path
  segment with a new non-recursive mkdir method in upstream `storage.repository.ts`.
- Rejected (2): one more conflict point in an upstream file for a case the Docker mount never hits.
- Chosen because: F-19 breaks the rule that a cache problem never stops startup; the deployment mounts the
  folder, so it always exists. README states that the folder must exist. (Source: user, 2026-12-03)

Q-4: [assumption] Cross-process race on in-place regeneration (row unchanged, same `updateId`): an API
worker read-through copy started just before the microservices worker's `replace()` can rename a stale
copy over the fresh one; the sync job cannot detect it because the name matches.
- Current assumption: acceptable for a single-user home server; the window is milliseconds and the next
  regeneration fixes it. (Source: final whole-branch review)
- Impact if wrong: one grid thumbnail shows the pre-rotation image until it is regenerated again.

## Architecture rework (2026-12-03, after the implementation was reviewed)

F-20: [verified] Upstream architecture facts that decide where fork logic belongs:
- Cores are a legacy pattern upstream removes: `access.core.ts` (8285803c9), `user.core.ts` (f63d25149) and
  `system-config.core.ts` (a019fb670) were moved to `utils/` functions and `BaseService`; only `StorageCore`
  remains.
- Module-level mutable state upstream is limited to process-wide config/env caches and library singletons
  (`config.repository.ts:418`, `utils/config.ts:19`, `logging.repository.ts:22`, `telemetry.repository.ts:57`,
  `storage.core.ts:48,50`); operational state lives in instance fields of DI-managed services
  (`hls.service.ts:25`, `transcoding.service.ts:41`).
- The 52 `BaseService` services never inject other services; they coordinate through jobs and events.
  Exceptions (`ApiService`, `FutoBackupsService`, `DatabaseBackupService`) are glue classes outside
  `BaseService`. Repositories depend mostly on infrastructure repositories (Logging, Config, Event).
- Every finished job emits the in-process event `JobSuccess { job, response }` (`job.service.ts:90`),
  consumed e.g. by `TelemetryService.onJobSuccess`.
- Cross-process server events exist: `HlsService` (API) calls `websocketRepository.serverSend('HlsSessionRequest',
  …)` and `TranscodingService` handles it with `@OnEvent({ name, server: true, workers: [Microservices] })`;
  server events are declared in the event map and `serverEvents` (`websocket.repository.ts`). `serverSend` is
  fire-and-forget.
(Source: git history and code on main 04cef6901; user questions 2026-12-03)

D-19: [accepted] **Integrate through events and one service instead of a core** (supersedes D-16 and the
`syncFiles()` hook placement of D-10; behaviour of D-3/D-6/D-9a/D-10/D-13/D-18 is kept).
- `ThumbnailCacheService` (`BaseService`) owns all cache writes and their state as instance fields (validated
  root, free-space minimum, in-flight set, warning flags). It runs in the microservices worker:
  bootstrap validation + queuing the sync job, the `ThumbnailCacheSync` job, the miss handler and the refresh.
- Read path: `viewThumbnail()` (API) only reads. If `IMMICH_THUMBNAIL_CACHE_LOCATION` is set and the cache file
  exists, it serves it; otherwise it serves the stored path and sends the new server event
  `ThumbnailCacheMiss { assetId, isEdited, updateId, path }` (fire-and-forget, HLS pattern). The service
  handles it with `@OnEvent({ server: true, workers: [Microservices] })` and copies (dedupe, max 4 concurrent,
  free-space guard, atomic copy).
- Refresh after regeneration: `@OnEvent({ name: 'JobSuccess' })` for `AssetGenerateThumbnails` and
  `AssetEditThumbnailGeneration` with response `Success`: delete the asset's cached copies, look up the current
  rows (`getThumbnailCacheFile`) and copy them. `MediaService` is no longer touched.
- Nightly: `handleNightlyJobs()` queues the sync job when the location is configured; the job skips when the
  cache is not enabled in its process.
- Pure helpers (path builder, regexes, file type) live in `server/src/utils/thumbnail-cache.ts`; no state.
- `ThumbnailCacheCore` and all module-level state are removed.
- Evaluated: (1) this design; (2) a `StorageCore`-style singleton core; (3) a `ThumbnailCacheRepository`
  injected through `BaseService`; (4) utils module with module-level state; (5) refresh via `JobSuccess` but no
  copy on miss (sync-only fill).
- Rejected (2): legacy pattern upstream removes, module state. (3): a repository holding policy and state, plus
  `BaseService`/test-util changes. (4): operational module state in a DI codebase. (5): first view stays slow
  until the first sync finishes.
- Chosen because: matches F-20 — services communicate via repositories, jobs and events; state lives on a
  DI-managed service; no core, no module state; fewer upstream touch points (no `MediaService` change).
- Accepted: the API process does not know whether the microservices worker validated the cache; with a broken
  cache every miss sends one event that the service ignores. Events are not persisted; lost or skipped misses
  are filled by the next sync. (Source: user, 2026-12-03)

D-20: [accepted] **Rename the server event `ThumbnailCacheMiss` to `ThumbnailCacheRequest`** (refines D-19, no
behaviour change). Upstream server events are named as requests/results between workers (`HlsSessionRequest`,
`HlsSegmentRequest`, `…Result`) or as lifecycle facts (`ConfigUpdate`, `LibraryCreate`); a "miss" describes internal
cache state instead of the message's purpose (the API asking the microservices worker to cache a thumbnail).
Handler renamed to `onThumbnailCacheRequest`. (Source: user, 2026-12-03)

D-21: [accepted] **Refresh loads all thumbnail rows of the asset in one query** (refines D-19).
`AssetJobRepository.getThumbnailCacheFiles(assetId)` replaces `getThumbnailCacheFile(assetId, isEdited)`; the refresh
copies every returned row instead of looking up the edited and unedited variant separately.
- Rationale: the refresh is triggered per asset (`JobSuccess` carries only the asset id), while the cache request and
  the sync job already work per file row. Loading the asset's rows does not hard-code which variants exist (a future
  upstream thumbnail variant is picked up without code change), uses one consistent snapshot instead of two lookups,
  and saves a query. (Source: user, 2026-12-04)

## Manual verification (2026-12-04, `mise dev`)

F-21: [verified] End-to-end in the dev stack with the cache mounted at `/thumb-cache`:
- startup: "Thumbnail cache enabled at /thumb-cache", sync "copied 55, pruned 0", 55 files in the `ab/cd` layout;
- copy on view (cache emptied first): 40 distinct misses → 40 `ThumbnailCacheRequest` sent by the API worker and
  received by the microservices worker → 39 copied (one skipped by the concurrency limit, by design), no errors,
  no temp files left; later views logged `Thumbnail cache hit`;
- rotate: edited thumbnail row written at 23:13:40.148 (new `updateId`), the `JobSuccess` refresh copied it before
  the next request (23:13:40.196 was a cache hit on the new file); cached copies byte-identical to the media files.
(Source: server logs with timestamps, sha256 of cache vs media files)

F-22: [verified] After rotating a photo, the web timeline keeps showing the old thumbnail until the page is
reloaded. Cause: the timeline keeps the asset's old thumbhash, so it requests the old thumbnail URL
(`c=<old thumbhash>`), which the browser answers from its HTTP cache without contacting the server. This is
pre-existing upstream behaviour: reproduced with the cache disabled (A/B test), and unrelated to this feature; a
reload shows the rotated thumbnail (served from the cache). (Source: request log, A/B test by the user)

## CI fix (2026-12-04)

F-23: [verified] CI `check-openapi` (oasdiff breaking check, `fail_on: ERR`) failed on PR #4: "in API GET
/queues/{name}/jobs added the new `ThumbnailCacheSync` enum value to the `items/name` response property". `JobName`
is part of the API through that response; adding a value to a response enum counts as breaking (strict client enums,
e.g. the generated Dart client, may fail to parse it). `CronJob` and `DatabaseLock` are not in the OpenAPI spec.
(Source: CI job log, `open-api/immich-openapi-specs.json` schemas)

D-22: [accepted] **The sync runs on the service's own cron instead of a BullMQ job** (supersedes D-6). No `JobName`
value. `ThumbnailCacheService` (microservices worker) takes `DatabaseLock.ThumbnailCacheSync` after validation; the
lock holder starts one sync in the background at bootstrap and registers `CronJob.ThumbnailCacheSync` at
`nightlyTasks.startTime` on `ConfigInit`, updated on `ConfigUpdate` (cron-plus-lock pattern of `VersionService`). A
`syncRunning` flag prevents overlapping runs. `QueueService` is untouched again; OpenAPI and SDK equal main.
- Evaluated: (1) own cron, no job name; (2) keep the job name and add an oasdiff ignore entry.
- Rejected (2): violates the fork rule that `check-openapi` stays green, and keeps a real risk for strict enum
  clients.
- Cost: no BullMQ retries or job visibility; a failed sync only logs and the next night runs again.
- (Source: user, 2026-12-04)

## Open Questions / Assumptions

Q-1: [assumption] Actual size split thumbnail vs. preview vs. fullsize on the user's server.
- Current assumption: F-5 ratios.
- Impact if wrong: if thumbnails are larger than expected the SSD budget may not suffice.

Q-2: [assumption] With CIFS `fsc` + cachefilesd, every open of a cached file still costs a round trip
to the Storage Box for revalidation, so latency for small thumbnails barely improves.
- Current assumption: true (CIFS opens are server operations; FS-Cache only saves data transfer).
- Impact if wrong: the zero-code kernel cache could be a viable alternative to fork code.

Q-3: [assumption] Every rewrite of a thumbnail file also writes its `asset_file` row (upsert), so
`updateId` changes.
- Current assumption: true (thumbnail generation calls `upsertFile(s)`; ON CONFLICT DO UPDATE fires the
  update trigger).
- Impact if wrong: a rewritten thumbnail keeps its old cache copy → stale grid image. Must be verified
  in code during planning.
- Resolved: FALSE, see F-17. Mitigation decided in the pre-mortem (D-10).

## Rejected Approaches

BullMQ job `ThumbnailCacheSync` / oasdiff ignore entry: breaks `check-openapi` (D-22, F-23).

ThumbnailCacheCore (core with module-level state), a StorageCore-style singleton, a ThumbnailCacheRepository, and a utils module with operational state (D-19, F-20).

Sync-only fill without copy on miss (D-19): first view slow until the first sync completes.

Creating the cache root (recursive or leaf-only mkdir) at bootstrap: recursive mkdir can hang startup (F-19); leaf-only needs an upstream file change (D-18).

One-level cache sharding: user prefers upstream's two-level layout (D-17).

One BullMQ job per cache miss: Redis overhead and extra enum value without benefit over the sync job (D-9a).

Caching previews, fullsize or face crops: not the goal (D-9b); face crops could be added later the same way.

Refuse to start when the cache folder is unusable (D-8).

Upstream-style integration into existing classes: more rebase conflicts, contribution unlikely (D-7).

Plain startup routine for the backfill (D-3, superseded by D-6): not the upstream pattern for long work.

Own admin-visible "Thumbnail cache" queue: UI/i18n/API diff for a maintenance task (D-6).

Hook-based cache invalidation as the only mechanism: fragile across upstream upgrades (D-5). Note: D-10 adds one hook in the single common sink `syncFiles()` on top of versioned names.

Always upserting the `asset_file` row on regeneration: changes upstream DB/sync behaviour (D-10).

Stat the Box file per request to detect changes: reintroduces the slow round trip (D-10).

LRU eviction with a size cap: complexity without benefit at this library size (D-4).

Lazy-only cache fill: first view of every photo stays slow (D-3).

Admin Jobs-page job for cache fill: API/UI/i18n diff not worth it (D-3). Reconsider if visible
progress or manual re-runs become necessary.

Move thumbnails to the SSD as primary storage: backup must change and DB paths need migration (see
D-1). Reconsider only if the Storage Box copy becomes unnecessary.

Reverse-proxy HTTP cache (nginx/Caddy): cache hits bypass Immich's permission check (D-2). Reconsider
only with a per-request `auth_request` design if fork code must be avoided.

Kernel FS-Cache (`cachefilesd` + CIFS `fsc`): caches previews/originals too and likely keeps the
per-open round trip (D-2, Q-2). Reconsider if a spike disproves Q-2.
