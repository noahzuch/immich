import { Injectable } from '@nestjs/common';
import { basename, join, resolve } from 'node:path';
import { StorageCore } from 'src/cores/storage.core.js';
import {
  THUMBNAIL_CACHE_FILE_REGEX,
  THUMBNAIL_CACHE_TMP_REGEX,
  ThumbnailCacheCore,
} from 'src/cores/thumbnail-cache.core.js';
import { OnEvent, OnJob } from 'src/decorators.js';
import { DatabaseLock, ImmichWorker, JobName, JobStatus, QueueName } from 'src/enum.js';
import { BaseService } from 'src/services/base.service.js';

const PROBE_FILE = '.immich-thumbnail-cache-check';
const STALE_TMP_AGE_MS = 60 * 60 * 1000;

const isInside = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

@Injectable()
export class ThumbnailCacheService extends BaseService {
  @OnEvent({ name: 'AppBootstrap' })
  async onBootstrap(): Promise<void> {
    const { location, minFreeBytes } = this.configRepository.getEnv().storage.thumbnailCache;
    ThumbnailCacheCore.disable();
    if (!location) {
      return;
    }

    const root = resolve(location);
    const media = resolve(StorageCore.getMediaLocation());
    if (isInside(root, media) || isInside(media, root)) {
      this.logger.error(`Thumbnail cache disabled: ${root} overlaps the media location ${media}`);
      return;
    }

    const probe = join(root, PROBE_FILE);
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
  async onBootstrapQueueSync(): Promise<void> {
    if (!ThumbnailCacheCore.isEnabled()) {
      return;
    }

    if (await this.databaseRepository.tryLock(DatabaseLock.ThumbnailCacheSync)) {
      await this.jobRepository.queue({ name: JobName.ThumbnailCacheSync });
    }
  }

  @OnJob({ name: JobName.ThumbnailCacheSync, queue: QueueName.BackgroundTask })
  async handleThumbnailCacheSync(): Promise<JobStatus> {
    const root = ThumbnailCacheCore.getRoot();
    if (!root) {
      return JobStatus.Skipped;
    }

    const core = new ThumbnailCacheCore(this.storageRepository, this.assetJobRepository, this.logger);
    const expected = new Set<string>();
    let copied = 0;

    // sequential on purpose: the media storage is the bottleneck
    for await (const row of this.assetJobRepository.streamThumbnailCacheFiles()) {
      const cachePath = ThumbnailCacheCore.getCachePath(root, row);
      expected.add(cachePath);
      if (!(await this.storageRepository.checkFileExists(cachePath)) && (await core.copy(row))) {
        copied++;
      }
    }

    let pruned = 0;
    const walk = this.storageRepository.walk({
      pathsToCrawl: [root],
      includeHidden: false,
      exclusionPatterns: [],
      take: 1000,
    });
    for await (const batch of walk) {
      for (const file of batch) {
        if (!file.startsWith(`${root}/`)) {
          continue;
        }

        try {
          if (await this.isPrunable(file, expected)) {
            await this.storageRepository.unlink(file);
            pruned++;
          }
        } catch (error) {
          this.logger.warn(`Failed to prune cached thumbnail ${file}: ${error}`);
        }
      }
    }

    try {
      await this.storageRepository.removeEmptyDirs(root);
    } catch (error) {
      this.logger.warn(`Failed to remove empty thumbnail cache folders: ${error}`);
    }

    this.logger.log(`Thumbnail cache sync: copied ${copied}, pruned ${pruned}`);
    return JobStatus.Success;
  }

  private async isPrunable(file: string, expected: Set<string>): Promise<boolean> {
    const name = basename(file);
    if (THUMBNAIL_CACHE_TMP_REGEX.test(name)) {
      const { mtimeMs } = await this.storageRepository.stat(file);
      return Date.now() - mtimeMs > STALE_TMP_AGE_MS;
    }

    return THUMBNAIL_CACHE_FILE_REGEX.test(name) && !expected.has(file);
  }
}
