import { Dirent, Stats } from 'node:fs';
import { StorageCore } from 'src/cores/storage.core.js';
import { ThumbnailCacheCore, ThumbnailCacheFile } from 'src/cores/thumbnail-cache.core.js';
import { DatabaseLock, JobName, JobStatus } from 'src/enum.js';
import { ThumbnailCacheService } from 'src/services/thumbnail-cache.service.js';
import { mockEnvData } from 'test/repositories/config.repository.mock.js';
import { ServiceMocks, makeStream, newTestService } from 'test/utils.js';

const GIB = 1024 ** 3;
const usage = (available: number) => ({ available, free: available, total: 100 * GIB });

const assetA = 'abcd0000-0000-4000-8000-00000000000a';
const assetB = 'abcd0000-0000-4000-8000-00000000000b';
const assetC = 'abcd0000-0000-4000-8000-00000000000c';
const deletedAsset = 'ef010000-0000-4000-8000-00000000000d';
const currentUpdateId = '11111111-1111-4111-8111-111111111111';
const oldUpdateId = '22222222-2222-4222-8222-222222222222';
const otherUpdateId = '33333333-3333-4333-8333-333333333333';

const row = (assetId: string): ThumbnailCacheFile => ({
  assetId,
  isEdited: false,
  updateId: currentUpdateId,
  path: `/data/thumbs/user/ab/cd/${assetId}_thumbnail.webp`,
});

const dir = (name: string) => ({ name, isFile: () => false, isDirectory: () => true }) as unknown as Dirent;
const file = (name: string) => ({ name, isFile: () => true, isDirectory: () => false }) as unknown as Dirent;
const other = (name: string) => ({ name, isFile: () => false, isDirectory: () => false }) as unknown as Dirent;

const setEnv = (mocks: ServiceMocks, location: string | undefined) => {
  mocks.config.getEnv.mockReturnValue(
    mockEnvData({ storage: { ignoreMountCheckErrors: false, thumbnailCache: { location, minFreeBytes: 0 } } }),
  );
};

describe(ThumbnailCacheService.name, () => {
  let sut: ThumbnailCacheService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(ThumbnailCacheService));
    ThumbnailCacheCore.reset();
    StorageCore.setMediaLocation('/data');
    setEnv(mocks, '/cache');
    mocks.storage.stat.mockResolvedValue({ isDirectory: () => true } as Stats);
    mocks.storage.createOrOverwriteFile.mockResolvedValue();
    mocks.storage.unlink.mockResolvedValue();
    mocks.storage.checkDiskUsage.mockResolvedValue(usage(50 * GIB));
    mocks.storage.copyFile.mockResolvedValue();
    mocks.storage.rename.mockResolvedValue();
    mocks.storage.removeEmptyDirs.mockResolvedValue();
  });

  afterAll(() => {
    ThumbnailCacheCore.reset();
  });

  it('should work', () => {
    expect(sut).toBeDefined();
  });

  describe('onBootstrap', () => {
    it('should do nothing when no location is configured', async () => {
      setEnv(mocks, undefined);

      await sut.onBootstrap();
      await sut.onBootstrapQueueSync();

      expect(mocks.storage.mkdirSync).not.toHaveBeenCalled();
      expect(ThumbnailCacheCore.isEnabled()).toBe(false);
      expect(mocks.job.queue).not.toHaveBeenCalled();
    });

    it('should enable the cache for a writable folder', async () => {
      await sut.onBootstrap();

      expect(mocks.storage.stat).toHaveBeenCalledWith('/cache');
      expect(mocks.storage.createOrOverwriteFile).toHaveBeenCalledWith(
        '/cache/.immich-thumbnail-cache-check',
        expect.any(Buffer),
      );
      expect(mocks.storage.unlink).toHaveBeenCalledWith('/cache/.immich-thumbnail-cache-check');
      expect(ThumbnailCacheCore.isEnabled()).toBe(true);
      expect(ThumbnailCacheCore.getRoot()).toBe('/cache');
      expect(mocks.logger.log).toHaveBeenCalledWith('Thumbnail cache enabled at /cache');
    });

    it('should disable the cache without creating the folder when it is missing', async () => {
      mocks.storage.stat.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

      await expect(sut.onBootstrap()).resolves.toBeUndefined();

      expect(mocks.storage.mkdirSync).not.toHaveBeenCalled();
      expect(mocks.storage.createOrOverwriteFile).not.toHaveBeenCalled();
      expect(mocks.logger.error).toHaveBeenCalledTimes(1);
      expect(mocks.logger.error).toHaveBeenCalledWith(
        expect.stringContaining('/cache does not exist or is not a directory'),
      );
      expect(ThumbnailCacheCore.isEnabled()).toBe(false);
    });

    it('should disable the cache when the path is not a directory', async () => {
      mocks.storage.stat.mockResolvedValue({ isDirectory: () => false } as Stats);

      await sut.onBootstrap();

      expect(mocks.logger.error).toHaveBeenCalledTimes(1);
      expect(mocks.storage.createOrOverwriteFile).not.toHaveBeenCalled();
      expect(ThumbnailCacheCore.isEnabled()).toBe(false);
    });

    it('should disable the cache when the folder is not writable', async () => {
      mocks.storage.createOrOverwriteFile.mockRejectedValue(new Error('EACCES'));

      await expect(sut.onBootstrap()).resolves.toBeUndefined();

      expect(mocks.logger.error).toHaveBeenCalledTimes(1);
      expect(mocks.logger.error).toHaveBeenCalledWith(expect.stringContaining('not writable'));
      expect(ThumbnailCacheCore.isEnabled()).toBe(false);
    });

    it('should disable a previously enabled cache when validation fails', async () => {
      ThumbnailCacheCore.enable('/cache', 0);
      mocks.storage.createOrOverwriteFile.mockRejectedValue(new Error('EACCES'));

      await sut.onBootstrap();

      expect(ThumbnailCacheCore.isEnabled()).toBe(false);
    });

    it.each(['/data', '/data/thumbs/cache', '/'])(
      'should reject %s overlapping the media location',
      async (location) => {
        setEnv(mocks, location);

        await sut.onBootstrap();

        expect(ThumbnailCacheCore.isEnabled()).toBe(false);
        expect(mocks.logger.error).toHaveBeenCalledTimes(1);
        expect(mocks.storage.mkdirSync).not.toHaveBeenCalled();
      },
    );

    it('should allow a sibling folder sharing the media location prefix', async () => {
      setEnv(mocks, '/datacache');

      await sut.onBootstrap();

      expect(ThumbnailCacheCore.isEnabled()).toBe(true);
      expect(ThumbnailCacheCore.getRoot()).toBe('/datacache');
      expect(mocks.logger.error).not.toHaveBeenCalled();
    });
  });

  describe('onBootstrapQueueSync', () => {
    it('should queue a sync when enabled and the lock is acquired', async () => {
      ThumbnailCacheCore.enable('/cache', 0);
      mocks.database.tryLock.mockResolvedValue(true);

      await sut.onBootstrapQueueSync();

      expect(mocks.database.tryLock).toHaveBeenCalledWith(DatabaseLock.ThumbnailCacheSync);
      expect(mocks.job.queue).toHaveBeenCalledWith({ name: JobName.ThumbnailCacheSync });
    });

    it('should not queue a sync without the lock', async () => {
      ThumbnailCacheCore.enable('/cache', 0);
      mocks.database.tryLock.mockResolvedValue(false);

      await sut.onBootstrapQueueSync();

      expect(mocks.job.queue).not.toHaveBeenCalled();
    });

    it('should not queue a sync when the cache is disabled', async () => {
      mocks.database.tryLock.mockResolvedValue(true);

      await sut.onBootstrapQueueSync();

      expect(mocks.database.tryLock).not.toHaveBeenCalled();
      expect(mocks.job.queue).not.toHaveBeenCalled();
    });
  });

  describe('handleThumbnailCacheSync', () => {
    it('should skip when the cache is disabled', async () => {
      await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Skipped);

      expect(mocks.assetJob.streamThumbnailCacheFiles).not.toHaveBeenCalled();
    });

    it('should copy only missing thumbnails', async () => {
      ThumbnailCacheCore.enable('/cache', 0);
      const a = row(assetA);
      const b = row(assetB);
      mocks.assetJob.streamThumbnailCacheFiles.mockReturnValue(makeStream([a, b]));
      mocks.storage.checkFileExists.mockImplementation((path) =>
        Promise.resolve(path === ThumbnailCacheCore.getCachePath('/cache', a)),
      );

      await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Success);

      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(1);
      expect(mocks.storage.copyFile).toHaveBeenCalledWith(b.path, expect.stringContaining(`${assetB}_thumbnail_`));
      expect(mocks.storage.rename).toHaveBeenCalledWith(
        expect.any(String),
        ThumbnailCacheCore.getCachePath('/cache', b),
      );
      expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('copied 1'));
    });

    describe('prune', () => {
      const HOUR = 60 * 60 * 1000;
      const MINUTE = 60 * 1000;

      const currentName = `${assetA}_thumbnail_${currentUpdateId}.webp`;
      const oldName = `${assetA}_thumbnail_${oldUpdateId}.webp`;
      const freshName = `${assetC}_thumbnail_${oldUpdateId}.webp`;
      const deletedName = `${deletedAsset}_thumbnail_${otherUpdateId}.webp`;
      const staleTmpName = `${assetB}_thumbnail_${otherUpdateId}.webp.tmp-0a1b2c3d`;
      const freshTmpName = `${assetC}_thumbnail_${otherUpdateId}.webp.tmp-0a1b2c3d`;

      const current = `/cache/ab/cd/${currentName}`;
      const old = `/cache/ab/cd/${oldName}`;
      const fresh = `/cache/ab/cd/${freshName}`;
      const deleted = `/cache/ef/01/${deletedName}`;
      const notes = '/cache/ab/cd/notes.txt';
      const staleTmp = `/cache/ab/cd/${staleTmpName}`;
      const freshTmp = `/cache/ab/cd/${freshTmpName}`;
      const link = '/cache/ab/cd/link.webp';

      const ages: Record<string, number> = { [old]: 2 * HOUR, [deleted]: 2 * HOUR, [staleTmp]: 2 * HOUR };

      beforeEach(() => {
        ThumbnailCacheCore.enable('/cache', 0);
        mocks.assetJob.streamThumbnailCacheFiles.mockReturnValue(makeStream([row(assetA)]));
        mocks.storage.checkFileExists.mockResolvedValue(true);
        mocks.storage.readdirWithTypes.mockImplementation((folder) => {
          const listing: Record<string, Dirent[]> = {
            '/cache': [dir('ab'), dir('ef'), file('stray.webp')],
            '/cache/ab': [dir('cd'), file('loose.webp')],
            '/cache/ef': [dir('01')],
            '/cache/ab/cd': [
              file(currentName),
              file(oldName),
              file(freshName),
              file('notes.txt'),
              file(staleTmpName),
              file(freshTmpName),
              other('link.webp'),
              dir('sub'),
            ],
            '/cache/ef/01': [file(deletedName)],
          };
          return Promise.resolve(listing[folder] ?? []);
        });
        mocks.storage.stat.mockImplementation((path) =>
          Promise.resolve({ mtimeMs: Date.now() - (ages[path] ?? 5 * MINUTE) } as Stats),
        );
      });

      it('should remove outdated, orphaned and stale temporary files', async () => {
        await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Success);

        expect(mocks.storage.unlink).toHaveBeenCalledTimes(3);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(old);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(deleted);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(staleTmp);
        expect(mocks.storage.removeEmptyDirs).toHaveBeenCalledWith('/cache');
        expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('pruned 3'));
      });

      it('should keep current, recently modified, foreign and non-file entries', async () => {
        await sut.handleThumbnailCacheSync();

        for (const kept of [current, fresh, freshTmp, notes, link, '/cache/stray.webp', '/cache/ab/loose.webp']) {
          expect(mocks.storage.unlink).not.toHaveBeenCalledWith(kept);
        }
        expect(mocks.storage.stat).not.toHaveBeenCalledWith(current);
        expect(mocks.storage.stat).not.toHaveBeenCalledWith(notes);
      });

      it('should log and skip a folder that cannot be listed', async () => {
        const listing = mocks.storage.readdirWithTypes.getMockImplementation()!;
        mocks.storage.readdirWithTypes.mockImplementation((folder) =>
          folder === '/cache/ab/cd' ? Promise.reject(new Error('EACCES')) : listing(folder),
        );

        await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Success);

        expect(mocks.logger.warn).toHaveBeenCalledWith(expect.stringContaining('/cache/ab/cd'));
        expect(mocks.storage.unlink).toHaveBeenCalledTimes(1);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(deleted);
      });

      it('should only delete files inside the cache root', async () => {
        await sut.handleThumbnailCacheSync();

        expect(mocks.storage.unlink).toHaveBeenCalled();
        for (const [path] of mocks.storage.unlink.mock.calls) {
          expect(path.startsWith('/cache/')).toBe(true);
        }
      });

      it('should continue pruning when a delete fails', async () => {
        mocks.storage.unlink.mockRejectedValueOnce(new Error('EBUSY'));

        await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Success);

        expect(mocks.storage.unlink).toHaveBeenCalledTimes(3);
        expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('pruned 2'));
      });
    });

    it('should not copy below the free-space limit but still prune', async () => {
      ThumbnailCacheCore.enable('/cache', 10 * GIB);
      mocks.storage.checkDiskUsage.mockResolvedValue(usage(1 * GIB));
      mocks.assetJob.streamThumbnailCacheFiles.mockReturnValue(makeStream([row(assetB)]));
      mocks.storage.checkFileExists.mockResolvedValue(false);
      const old = `/cache/ab/cd/${assetA}_thumbnail_${oldUpdateId}.webp`;
      mocks.storage.readdirWithTypes.mockImplementation((folder) => {
        const listing: Record<string, Dirent[]> = {
          '/cache': [dir('ab')],
          '/cache/ab': [dir('cd')],
          '/cache/ab/cd': [file(`${assetA}_thumbnail_${oldUpdateId}.webp`)],
        };
        return Promise.resolve(listing[folder] ?? []);
      });
      mocks.storage.stat.mockResolvedValue({ mtimeMs: Date.now() - 2 * 60 * 60 * 1000 } as Stats);

      await expect(sut.handleThumbnailCacheSync()).resolves.toBe(JobStatus.Success);

      expect(mocks.storage.copyFile).not.toHaveBeenCalled();
      expect(mocks.storage.unlink).toHaveBeenCalledWith(old);
      expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('copied 0, pruned 1'));
    });
  });
});
