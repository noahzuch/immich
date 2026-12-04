import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { StorageCore } from 'src/cores/storage.core.js';
import { OnEvent } from 'src/decorators.js';
import { SystemConfig } from 'src/dtos/config.dto.js';
import { CronJob, DatabaseLock, ImmichWorker, JobName, JobStatus } from 'src/enum.js';
import type { ArgOf } from 'src/repositories/event.repository.js';
import { BaseService } from 'src/services/base.service.js';
import { handlePromiseError } from 'src/utils/misc.js';
import {
  THUMBNAIL_CACHE_FILE_REGEX,
  THUMBNAIL_CACHE_TMP_REGEX,
  getThumbnailCacheAssetRegex,
  getThumbnailCacheFolder,
  getThumbnailCachePath,
  getThumbnailCacheRoot,
  type ThumbnailCacheFile,
} from 'src/utils/thumbnail-cache.js';

const PROBE_FILE = '.immich-thumbnail-cache-check';
const STALE_AGE_MS = 60 * 60 * 1000;
const WARN_INTERVAL_MS = 60 * 1000;
export const THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS = 4;

// same schedule as the nightly tasks (`QueueService`), but in the microservices worker that owns the cache
const asNightlyCron = ({ nightlyTasks }: SystemConfig) => {
  const [hours, minutes] = nightlyTasks.startTime.split(':').map(Number);
  return `${minutes} ${hours} * * *`;
};

const isInside = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

// Fork feature: keeps a copy of every grid thumbnail in a local cache folder.
// All cache writes happen here, in the microservices worker. `viewThumbnail()` only reads the cache and reports
// misses with the `ThumbnailCacheRequest` server event.
@Injectable()
export class ThumbnailCacheService extends BaseService {
  /** validated cache root; undefined while the cache is disabled in this process */
  private root?: string;
  private minFreeBytes = 0;
  private inFlight = new Set<string>();
  private lowSpaceWarned = false;
  private lastWarnAt?: number;
  /** only the instance holding the lock schedules and runs the sync */
  private syncLock = false;
  private syncRunning = false;

  @OnEvent({ name: 'AppBootstrap', workers: [ImmichWorker.Microservices] })
  async onBootstrap(): Promise<void> {
    this.root = await this.validate(getThumbnailCacheRoot(this.configRepository));
    this.minFreeBytes = this.configRepository.getEnv().storage.thumbnailCache.minFreeBytes;
    if (!this.root) {
      return;
    }

    this.logger.log(`Thumbnail cache enabled at ${this.root}`);
    this.syncLock = await this.databaseRepository.tryLock(DatabaseLock.ThumbnailCacheSync);
    if (this.syncLock) {
      handlePromiseError(this.sync(), this.logger);
    }
  }

  @OnEvent({ name: 'ConfigInit', workers: [ImmichWorker.Microservices] })
  onConfigInit({ newConfig }: ArgOf<'ConfigInit'>): void {
    if (!this.root || !this.syncLock) {
      return;
    }

    this.cronRepository.create({
      name: CronJob.ThumbnailCacheSync,
      expression: asNightlyCron(newConfig),
      start: true,
      onTick: () => handlePromiseError(this.sync(), this.logger),
    });
  }

  @OnEvent({ name: 'ConfigUpdate', server: true, workers: [ImmichWorker.Microservices] })
  onConfigUpdate({ newConfig }: ArgOf<'ConfigUpdate'>): void {
    if (!this.root || !this.syncLock) {
      return;
    }

    this.cronRepository.update({ name: CronJob.ThumbnailCacheSync, expression: asNightlyCron(newConfig), start: true });
  }

  @OnEvent({ name: 'ThumbnailCacheRequest', server: true, workers: [ImmichWorker.Microservices] })
  async onThumbnailCacheRequest(file: ArgOf<'ThumbnailCacheRequest'>): Promise<void> {
    if (!this.root || !StorageCore.isImmichPath(file.path)) {
      return;
    }

    const cachePath = getThumbnailCachePath(this.root, file);
    if (this.inFlight.has(cachePath) || this.inFlight.size >= THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS) {
      return;
    }

    this.inFlight.add(cachePath);
    try {
      await this.copy(file);
    } finally {
      this.inFlight.delete(cachePath);
    }
  }

  /** Regenerating a thumbnail can keep its row (and `updateId`) unchanged, so the cached copy is replaced. */
  @OnEvent({ name: 'JobSuccess' })
  async onJobSuccess({ job, response }: ArgOf<'JobSuccess'>): Promise<void> {
    if (!this.root || response !== JobStatus.Success) {
      return;
    }

    if (job.name === JobName.AssetGenerateThumbnails || job.name === JobName.AssetEditThumbnailGeneration) {
      await this.refresh(job.data.id);
    }
  }

  /** Copies missing thumbnails and prunes outdated copies; runs at startup and nightly, never twice at once. */
  async sync(): Promise<void> {
    const root = this.root;
    if (!root || this.syncRunning) {
      return;
    }

    this.syncRunning = true;
    try {
      await this.syncFolder(root);
    } finally {
      this.syncRunning = false;
    }
  }

  private async syncFolder(root: string): Promise<void> {
    const expected = new Set<string>();
    let copied = 0;

    // sequential on purpose: the media storage is the bottleneck
    for await (const row of this.assetJobRepository.streamThumbnailCacheFiles()) {
      const cachePath = getThumbnailCachePath(root, row);
      expected.add(cachePath);
      if (!(await this.storageRepository.checkFileExists(cachePath)) && (await this.copy(row))) {
        copied++;
      }
    }

    let pruned = 0;
    for (const file of await this.listCacheFiles(root)) {
      try {
        if (await this.isPrunable(file, expected)) {
          await this.storageRepository.unlink(file);
          pruned++;
        }
      } catch (error) {
        this.logger.warn(`Failed to prune cached thumbnail ${file}: ${error}`);
      }
    }

    try {
      await this.storageRepository.removeEmptyDirs(root);
    } catch (error) {
      this.logger.warn(`Failed to remove empty thumbnail cache folders: ${error}`);
    }

    this.logger.log(`Thumbnail cache sync: copied ${copied}, pruned ${pruned}`);
  }

  private async validate(root: string | undefined): Promise<string | undefined> {
    if (!root) {
      return;
    }

    const media = StorageCore.getMediaLocation();
    if (isInside(root, media) || isInside(media, root)) {
      this.logger.error(`Thumbnail cache disabled: ${root} overlaps the media location ${media}`);
      return;
    }

    // never create the root: recursive mkdir can loop forever on paths like /proc/x
    try {
      const stats = await this.storageRepository.stat(root);
      if (!stats.isDirectory()) {
        throw new Error('not a directory');
      }
    } catch (error) {
      this.logger.error(`Thumbnail cache disabled: ${root} does not exist or is not a directory: ${error}`);
      return;
    }

    const probe = join(root, PROBE_FILE);
    try {
      await this.storageRepository.createOrOverwriteFile(probe, Buffer.from('ok'));
      await this.storageRepository.unlink(probe);
    } catch (error) {
      this.logger.error(`Thumbnail cache disabled: ${root} is not writable: ${error}`);
      return;
    }

    return root;
  }

  /** Deletes all cached copies of an asset, then copies its current thumbnails. */
  private async refresh(assetId: string): Promise<void> {
    const root = this.root;
    if (!root) {
      return;
    }

    const folder = getThumbnailCacheFolder(root, assetId);
    const own = getThumbnailCacheAssetRegex(assetId);
    let names: string[] = [];
    try {
      names = await this.storageRepository.readdir(folder);
    } catch {
      // nothing cached for this asset yet
    }

    for (const name of names) {
      if (!own.test(name)) {
        continue;
      }

      try {
        await this.storageRepository.unlink(join(folder, name));
      } catch (error) {
        this.warnRateLimited(`Failed to delete cached thumbnail ${name}: ${error}`);
      }
    }

    try {
      for (const row of await this.assetJobRepository.getThumbnailCacheFiles(assetId)) {
        await this.copy(row);
      }
    } catch (error) {
      this.warnRateLimited(`Failed to refresh cached thumbnails for ${assetId}: ${error}`);
    }
  }

  /** The only way files get into the cache: free-space guard, temp file + atomic rename, never throws. */
  private async copy(file: ThumbnailCacheFile): Promise<boolean> {
    const root = this.root;
    if (!root) {
      return false;
    }

    let tmp: string | undefined;
    try {
      const { available } = await this.storageRepository.checkDiskUsage(root);
      if (available < this.minFreeBytes) {
        if (!this.lowSpaceWarned) {
          this.lowSpaceWarned = true;
          this.logger.warn(
            `Thumbnail cache has less than ${this.minFreeBytes} bytes free (${available} available), not caching new thumbnails`,
          );
        }
        return false;
      }
      this.lowSpaceWarned = false;

      const cachePath = getThumbnailCachePath(root, file);
      this.storageRepository.mkdirSync(dirname(cachePath));
      tmp = `${cachePath}.tmp-${randomBytes(4).toString('hex')}`;
      await this.storageRepository.copyFile(file.path, tmp);
      await this.storageRepository.rename(tmp, cachePath);
      return true;
    } catch (error) {
      if (tmp) {
        await this.storageRepository.unlink(tmp).catch(() => {});
      }
      this.warnRateLimited(`Failed to copy thumbnail ${file.assetId} to the cache: ${error}`);
      return false;
    }
  }

  private warnRateLimited(message: string) {
    const now = Date.now();
    if (this.lastWarnAt !== undefined && now - this.lastWarnAt < WARN_INTERVAL_MS) {
      return;
    }
    this.lastWarnAt = now;
    this.logger.warn(message);
  }

  // the cache layout is fixed (<root>/<ab>/<cd>/<file>); walk() would skip temp files (unsupported extension)
  private async listCacheFiles(root: string): Promise<string[]> {
    const files: string[] = [];
    for (const first of await this.listEntries(root, 'directory')) {
      for (const second of await this.listEntries(first, 'directory')) {
        files.push(...(await this.listEntries(second, 'file')));
      }
    }
    return files;
  }

  private async listEntries(folder: string, kind: 'file' | 'directory'): Promise<string[]> {
    try {
      const entries = await this.storageRepository.readdirWithTypes(folder);
      return entries
        .filter((entry) => (kind === 'file' ? entry.isFile() : entry.isDirectory()))
        .map((entry) => join(folder, entry.name));
    } catch (error) {
      this.logger.warn(`Failed to list thumbnail cache folder ${folder}: ${error}`);
      return [];
    }
  }

  private async isStale(file: string): Promise<boolean> {
    const { mtimeMs } = await this.storageRepository.stat(file);
    return Date.now() - mtimeMs > STALE_AGE_MS;
  }

  private async isPrunable(file: string, expected: Set<string>): Promise<boolean> {
    const name = basename(file);
    if (THUMBNAIL_CACHE_TMP_REGEX.test(name)) {
      return this.isStale(file);
    }

    if (!THUMBNAIL_CACHE_FILE_REGEX.test(name) || expected.has(file)) {
      return false;
    }

    // a thumbnail refreshed while the job was running is not in the expected set yet
    return this.isStale(file);
  }
}
