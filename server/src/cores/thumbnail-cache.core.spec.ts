import { Mocked, vitest } from 'vitest';
import {
  THUMBNAIL_CACHE_FILE_REGEX,
  THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS,
  THUMBNAIL_CACHE_TMP_REGEX,
  ThumbnailCacheCore,
  ThumbnailCacheFile,
} from 'src/cores/thumbnail-cache.core.js';
import { AssetJobRepository } from 'src/repositories/asset-job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';
import type { RepositoryInterface } from 'src/types.js';
import { newStorageRepositoryMock } from 'test/repositories/storage.repository.mock.js';
import { getMocks } from 'test/utils.js';

const assetId = 'abcd1234-0000-4000-8000-000000000000';
const updateId = '11111111-2222-4333-8444-555555555555';
const root = '/cache';
const cacheFolder = '/cache/ab/cd';

const makeFile = (overrides: Partial<ThumbnailCacheFile> = {}): ThumbnailCacheFile => ({
  assetId,
  isEdited: false,
  updateId,
  path: `/data/thumbs/x/ab/cd/${assetId}_thumbnail.webp`,
  ...overrides,
});

const cachePathOf = (file: ThumbnailCacheFile) => ThumbnailCacheCore.getCachePath(root, file);
const GIB = 1024 ** 3;
const usage = (available: number) => ({ available, free: available, total: 100 * GIB });

describe(ThumbnailCacheCore.name, () => {
  let sut: ThumbnailCacheCore;
  let storage: Mocked<RepositoryInterface<StorageRepository>>;
  let assetJob: { getThumbnailCacheFile: ReturnType<typeof vitest.fn> };
  let logger: Mocked<LoggingRepository>;

  beforeEach(() => {
    ThumbnailCacheCore.reset();
    storage = newStorageRepositoryMock();
    assetJob = { getThumbnailCacheFile: vitest.fn() };
    logger = getMocks().logger as Mocked<LoggingRepository>;
    sut = new ThumbnailCacheCore(
      storage as unknown as StorageRepository,
      assetJob as unknown as AssetJobRepository,
      logger,
    );
    storage.checkDiskUsage.mockResolvedValue(usage(50 * GIB));
    storage.copyFile.mockResolvedValue();
    storage.rename.mockResolvedValue();
    storage.unlink.mockResolvedValue();
  });

  afterEach(() => {
    vitest.useRealTimers();
  });

  describe('getCachePath', () => {
    it('should build a sharded path', () => {
      const path = cachePathOf(makeFile());
      expect(path).toBe(`/cache/ab/cd/${assetId}_thumbnail_${updateId}.webp`);
      expect(path.split('/').pop()).toMatch(THUMBNAIL_CACHE_FILE_REGEX);
    });

    it('should mark edited thumbnails', () => {
      const path = cachePathOf(makeFile({ isEdited: true }));
      expect(path).toContain('_thumbnail_edited_');
      expect(path.split('/').pop()).toMatch(THUMBNAIL_CACHE_FILE_REGEX);
    });

    it('should recognise temporary files', () => {
      expect('a.webp.tmp-0123abcd').toMatch(THUMBNAIL_CACHE_TMP_REGEX);
    });
  });

  describe('when disabled', () => {
    it('should return the original path without touching storage', async () => {
      const file = makeFile();
      await expect(sut.resolve(file)).resolves.toBe(file.path);
      await expect(sut.copy(file)).resolves.toBe(false);
      await sut.replace(assetId, false);
      for (const fn of Object.values(storage)) {
        expect(fn).not.toHaveBeenCalled();
      }
      expect(assetJob.getThumbnailCacheFile).not.toHaveBeenCalled();
    });
  });

  describe('resolve', () => {
    beforeEach(() => {
      ThumbnailCacheCore.enable(root, 5 * GIB);
    });

    it('should return the cache path on a hit', async () => {
      const file = makeFile();
      storage.checkFileExists.mockResolvedValue(true);
      await expect(sut.resolve(file)).resolves.toBe(cachePathOf(file));
      expect(storage.copyFile).not.toHaveBeenCalled();
    });

    it('should return the original path on a miss without waiting for the copy', async () => {
      const file = makeFile();
      storage.checkFileExists.mockResolvedValue(false);
      storage.copyFile.mockReturnValue(new Promise(() => {}));
      await expect(sut.resolve(file)).resolves.toBe(file.path);
      await vitest.waitFor(() => expect(storage.copyFile).toHaveBeenCalledTimes(1));
    });

    it('should fall back to the original path when the lookup fails', async () => {
      const file = makeFile();
      storage.checkFileExists.mockRejectedValue(new Error('boom'));
      await expect(sut.resolve(file)).resolves.toBe(file.path);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('should copy a missed file only once while pending', async () => {
      const file = makeFile();
      storage.checkFileExists.mockResolvedValue(false);
      storage.copyFile.mockReturnValue(new Promise(() => {}));
      await sut.resolve(file);
      await vitest.waitFor(() => expect(storage.copyFile).toHaveBeenCalledTimes(1));
      await sut.resolve(file);
      await new Promise((resolve) => setImmediate(resolve));
      expect(storage.copyFile).toHaveBeenCalledTimes(1);
    });

    it('should cap concurrent fills', async () => {
      storage.checkFileExists.mockResolvedValue(false);
      const resolvers: Array<() => void> = [];
      storage.copyFile.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolvers.push(resolve);
          }),
      );
      const ids = Array.from(
        { length: THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS + 1 },
        (_, i) => `abcd1234-0000-4000-8000-00000000000${i}`,
      );
      for (const id of ids.slice(0, -1)) {
        await sut.resolve(makeFile({ assetId: id }));
      }
      await vitest.waitFor(() => expect(storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS));

      await sut.resolve(makeFile({ assetId: ids.at(-1) }));
      await new Promise((resolve) => setImmediate(resolve));
      expect(storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS);

      resolvers[0]();
      await vitest.waitFor(() => expect(storage.rename).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setImmediate(resolve));
      await sut.resolve(makeFile({ assetId: ids.at(-1) }));
      await vitest.waitFor(() =>
        expect(storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS + 1),
      );
    });
  });

  describe('copy', () => {
    beforeEach(() => {
      ThumbnailCacheCore.enable(root, 5 * GIB);
    });

    it('should copy atomically through a temporary file', async () => {
      const file = makeFile();
      const cachePath = cachePathOf(file);
      await expect(sut.copy(file)).resolves.toBe(true);
      expect(storage.mkdirSync).toHaveBeenCalledWith(cacheFolder);
      expect(storage.copyFile).toHaveBeenCalledWith(file.path, expect.stringMatching(/\.tmp-[0-9a-f]{8}$/));
      const tmp = storage.copyFile.mock.calls[0][1];
      expect(tmp.startsWith(`${cachePath}.tmp-`)).toBe(true);
      expect(storage.rename).toHaveBeenCalledWith(tmp, cachePath);
    });

    it('should return false, clean up and rate-limit warnings when copying fails', async () => {
      vitest.useFakeTimers();
      storage.copyFile.mockRejectedValue(new Error('disk'));
      const file = makeFile();
      for (let i = 0; i < 3; i++) {
        await expect(sut.copy(file)).resolves.toBe(false);
      }
      expect(storage.unlink).toHaveBeenCalledTimes(3);
      expect(storage.unlink).toHaveBeenCalledWith(storage.copyFile.mock.calls[0][1]);
      expect(logger.warn).toHaveBeenCalledTimes(1);

      vitest.advanceTimersByTime(61_000);
      await sut.copy(file);
      expect(logger.warn).toHaveBeenCalledTimes(2);
    });

    it('should ignore unlink errors after a failure', async () => {
      storage.copyFile.mockRejectedValue(new Error('disk'));
      storage.unlink.mockRejectedValue(new Error('nope'));
      await expect(sut.copy(makeFile())).resolves.toBe(false);
    });

    it('should not copy when free space is below the threshold, warning once', async () => {
      storage.checkDiskUsage.mockResolvedValue(usage(GIB));
      const file = makeFile();
      await expect(sut.copy(file)).resolves.toBe(false);
      await expect(sut.copy(file)).resolves.toBe(false);
      expect(storage.checkDiskUsage).toHaveBeenCalledWith(root);
      expect(storage.copyFile).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);

      storage.checkDiskUsage.mockResolvedValue(usage(50 * GIB));
      await expect(sut.copy(file)).resolves.toBe(true);

      storage.checkDiskUsage.mockResolvedValue(usage(GIB));
      await sut.copy(file);
      expect(logger.warn).toHaveBeenCalledTimes(2);
    });
  });

  describe('replace', () => {
    beforeEach(() => {
      ThumbnailCacheCore.enable(root, 5 * GIB);
    });

    const otherId = 'abcd9999-0000-4000-8000-000000000000';
    const row = { updateId, path: '/data/thumbs/x/ab/cd/new.webp' };

    it('should delete old copies of the same kind and copy the current version', async () => {
      storage.readdir.mockResolvedValue([
        `${assetId}_thumbnail_${'0'.repeat(8)}-0000-4000-8000-000000000000.webp`,
        `${assetId}_thumbnail_edited_${'0'.repeat(8)}-0000-4000-8000-000000000000.webp`,
        `${otherId}_thumbnail_${'0'.repeat(8)}-0000-4000-8000-000000000000.webp`,
        'foreign.txt',
      ]);
      assetJob.getThumbnailCacheFile.mockResolvedValue(row);

      await sut.replace(assetId, false);

      expect(storage.readdir).toHaveBeenCalledWith(cacheFolder);
      expect(storage.unlink).toHaveBeenCalledTimes(1);
      expect(storage.unlink).toHaveBeenCalledWith(
        `${cacheFolder}/${assetId}_thumbnail_${'0'.repeat(8)}-0000-4000-8000-000000000000.webp`,
      );
      expect(assetJob.getThumbnailCacheFile).toHaveBeenCalledWith(assetId, false);
      expect(storage.copyFile).toHaveBeenCalledWith(row.path, expect.stringContaining(`_thumbnail_${updateId}.webp`));

      const [unlinkOrder] = storage.unlink.mock.invocationCallOrder;
      expect(unlinkOrder).toBeLessThan(assetJob.getThumbnailCacheFile.mock.invocationCallOrder[0]);
      expect(unlinkOrder).toBeLessThan(storage.copyFile.mock.invocationCallOrder[0]);
    });

    it('should leave no copy when the copy fails', async () => {
      storage.readdir.mockResolvedValue([]);
      assetJob.getThumbnailCacheFile.mockResolvedValue(row);
      storage.copyFile.mockRejectedValue(new Error('disk'));
      await expect(sut.replace(assetId, false)).resolves.toBeUndefined();
      expect(storage.rename).not.toHaveBeenCalled();
    });

    it('should still look up and copy when the folder does not exist', async () => {
      storage.readdir.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      assetJob.getThumbnailCacheFile.mockResolvedValue(row);
      await sut.replace(assetId, false);
      expect(storage.copyFile).toHaveBeenCalledTimes(1);
    });

    it('should copy nothing when the asset has no thumbnail', async () => {
      storage.readdir.mockResolvedValue([]);
      assetJob.getThumbnailCacheFile.mockResolvedValue(undefined);
      await sut.replace(assetId, true);
      expect(storage.copyFile).not.toHaveBeenCalled();
    });

    it('should never throw', async () => {
      storage.readdir.mockResolvedValue([]);
      assetJob.getThumbnailCacheFile.mockRejectedValue(new Error('db'));
      await expect(sut.replace(assetId, false)).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalled();
    });
  });
});
