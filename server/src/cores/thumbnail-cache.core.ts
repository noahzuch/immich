import { randomBytes } from 'node:crypto';
import { dirname, extname, join } from 'node:path';
import { AssetJobRepository } from 'src/repositories/asset-job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';

export type ThumbnailCacheFile = { assetId: string; isEdited: boolean; updateId: string; path: string };

export const THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS = 4;
export const THUMBNAIL_CACHE_FILE_REGEX = /^[0-9a-f-]{36}_thumbnail(_edited)?_[0-9a-f-]{36}\.[a-z0-9]+$/i;
export const THUMBNAIL_CACHE_TMP_REGEX = /\.tmp-[0-9a-f]{8}$/;

const WARN_INTERVAL_MS = 60_000;

type State = {
  root?: string;
  minFreeBytes: number;
  inFlight: Set<string>;
  lowSpaceWarned: boolean;
  lastWarnAt?: number;
};

const state: State = { minFreeBytes: 0, inFlight: new Set(), lowSpaceWarned: false };

const warnRateLimited = (logger: LoggingRepository, message: string) => {
  const now = Date.now();
  if (state.lastWarnAt !== undefined && now - state.lastWarnAt < WARN_INTERVAL_MS) {
    return;
  }
  state.lastWarnAt = now;
  logger.warn(message);
};

export class ThumbnailCacheCore {
  constructor(
    private storageRepository: StorageRepository,
    private assetJobRepository: AssetJobRepository,
    private logger: LoggingRepository,
  ) {}

  static enable(root: string, minFreeBytes: number) {
    state.root = root;
    state.minFreeBytes = minFreeBytes;
  }

  static disable() {
    state.root = undefined;
  }

  static reset() {
    state.root = undefined;
    state.minFreeBytes = 0;
    state.inFlight.clear();
    state.lowSpaceWarned = false;
    state.lastWarnAt = undefined;
  }

  static isEnabled() {
    return state.root !== undefined;
  }

  static getRoot() {
    return state.root;
  }

  static getCachePath(root: string, { assetId, isEdited, updateId, path }: ThumbnailCacheFile) {
    const name = `${assetId}_thumbnail${isEdited ? '_edited' : ''}_${updateId}${extname(path)}`;
    return join(root, assetId.slice(0, 2), assetId.slice(2, 4), name);
  }

  async resolve(file: ThumbnailCacheFile): Promise<string> {
    const root = state.root;
    if (!root) {
      return file.path;
    }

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

  async copy(file: ThumbnailCacheFile): Promise<boolean> {
    const root = state.root;
    if (!root) {
      return false;
    }

    let tmp: string | undefined;
    try {
      const { available } = await this.storageRepository.checkDiskUsage(root);
      if (available < state.minFreeBytes) {
        if (!state.lowSpaceWarned) {
          state.lowSpaceWarned = true;
          this.logger.warn(
            `Thumbnail cache has less than ${state.minFreeBytes} bytes free (${available} available), not caching new thumbnails`,
          );
        }
        return false;
      }
      state.lowSpaceWarned = false;

      const cachePath = ThumbnailCacheCore.getCachePath(root, file);
      this.storageRepository.mkdirSync(dirname(cachePath));
      tmp = `${cachePath}.tmp-${randomBytes(4).toString('hex')}`;
      await this.storageRepository.copyFile(file.path, tmp);
      await this.storageRepository.rename(tmp, cachePath);
      return true;
    } catch (error) {
      if (tmp) {
        void Promise.resolve(this.storageRepository.unlink(tmp)).catch(() => {});
      }
      warnRateLimited(this.logger, `Failed to copy thumbnail ${file.assetId} to the cache: ${error}`);
      return false;
    }
  }

  async replace(assetId: string, isEdited: boolean): Promise<void> {
    const root = state.root;
    if (!root) {
      return;
    }

    try {
      const folder = join(root, assetId.slice(0, 2), assetId.slice(2, 4));
      const own = new RegExp(
        String.raw`^${assetId}_thumbnail${isEdited ? '_edited' : ''}_[0-9a-f-]{36}\.[a-z0-9]+$`,
        'i',
      );

      let names: string[] = [];
      try {
        names = await this.storageRepository.readdir(folder);
      } catch {
        // folder does not exist yet
      }

      for (const name of names) {
        if (!own.test(name)) {
          continue;
        }
        try {
          await this.storageRepository.unlink(join(folder, name));
        } catch (error) {
          this.logger.warn(`Failed to delete cached thumbnail ${name}: ${error}`);
        }
      }

      const row = await this.assetJobRepository.getThumbnailCacheFile(assetId, isEdited);
      if (row) {
        await this.copy({ assetId, isEdited, updateId: row.updateId, path: row.path });
      }
    } catch (error) {
      this.logger.warn(`Failed to replace cached thumbnail for ${assetId}: ${error}`);
    }
  }
}
