import { Dirent, Stats } from 'node:fs';
import { StorageCore } from 'src/cores/storage.core.js';
import { defaults } from 'src/dtos/config.dto.js';
import { CronJob, DatabaseLock, JobName, JobStatus } from 'src/enum.js';
import { THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS, ThumbnailCacheService } from 'src/services/thumbnail-cache.service.js';
import { ThumbnailCacheFile, getThumbnailCachePath } from 'src/utils/thumbnail-cache.js';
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

const config = (startTime: string) => ({ ...defaults, nightlyTasks: { ...defaults.nightlyTasks, startTime } });

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe(ThumbnailCacheService.name, () => {
  let sut: ThumbnailCacheService;
  let mocks: ServiceMocks;

  const setEnv = (location: string | undefined, minFreeBytes = 0) => {
    mocks.config.getEnv.mockReturnValue(
      mockEnvData({ storage: { ignoreMountCheckErrors: false, thumbnailCache: { location, minFreeBytes } } }),
    );
  };

  /** bootstraps the service with a valid /cache folder and clears the calls made by the bootstrap */
  const enable = async (minFreeBytes = 0) => {
    setEnv('/cache', minFreeBytes);
    await sut.onBootstrap();
    vitest.clearAllMocks();
  };

  const expectSyncDisabled = async () => {
    await sut.sync();
    expect(mocks.assetJob.streamThumbnailCacheFiles).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    ({ sut, mocks } = newTestService(ThumbnailCacheService));
    mocks.assetJob.streamThumbnailCacheFiles.mockReturnValue(makeStream([]));
    mocks.storage.readdirWithTypes.mockResolvedValue([]);
    mocks.cron.create.mockReturnValue();
    mocks.cron.update.mockReturnValue();
    StorageCore.setMediaLocation('/data');
    setEnv('/cache');
    mocks.storage.stat.mockResolvedValue({ isDirectory: () => true } as Stats);
    mocks.storage.createOrOverwriteFile.mockResolvedValue();
    mocks.storage.unlink.mockResolvedValue();
    mocks.storage.checkDiskUsage.mockResolvedValue(usage(50 * GIB));
    mocks.storage.copyFile.mockResolvedValue();
    mocks.storage.rename.mockResolvedValue();
    mocks.storage.readdir.mockResolvedValue([]);
    mocks.storage.removeEmptyDirs.mockResolvedValue();
  });

  it('should work', () => {
    expect(sut).toBeDefined();
  });

  describe('onBootstrap', () => {
    it('should do nothing when no location is configured', async () => {
      setEnv(undefined);
      mocks.database.tryLock.mockResolvedValue(true);

      await sut.onBootstrap();

      expect(mocks.storage.stat).not.toHaveBeenCalled();
      expect(mocks.database.tryLock).not.toHaveBeenCalled();
      await expectSyncDisabled();
    });

    it('should enable the cache for a writable folder and start a sync', async () => {
      mocks.database.tryLock.mockResolvedValue(true);

      await sut.onBootstrap();

      expect(mocks.storage.stat).toHaveBeenCalledWith('/cache');
      expect(mocks.storage.createOrOverwriteFile).toHaveBeenCalledWith(
        '/cache/.immich-thumbnail-cache-check',
        expect.any(Buffer),
      );
      expect(mocks.storage.unlink).toHaveBeenCalledWith('/cache/.immich-thumbnail-cache-check');
      expect(mocks.logger.log).toHaveBeenCalledWith('Thumbnail cache enabled at /cache');
      expect(mocks.database.tryLock).toHaveBeenCalledWith(DatabaseLock.ThumbnailCacheSync);
      await vitest.waitFor(() =>
        expect(mocks.logger.log).toHaveBeenCalledWith('Thumbnail cache sync: copied 0, pruned 0'),
      );
    });

    it('should neither sync nor schedule without the lock', async () => {
      mocks.database.tryLock.mockResolvedValue(false);

      await sut.onBootstrap();
      sut.onConfigInit({ newConfig: defaults });

      expect(mocks.logger.log).toHaveBeenCalledWith('Thumbnail cache enabled at /cache');
      expect(mocks.assetJob.streamThumbnailCacheFiles).not.toHaveBeenCalled();
      expect(mocks.cron.create).not.toHaveBeenCalled();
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
      expect(mocks.database.tryLock).not.toHaveBeenCalled();
      await expectSyncDisabled();
    });

    it('should disable the cache when the path is not a directory', async () => {
      mocks.storage.stat.mockResolvedValue({ isDirectory: () => false } as Stats);

      await sut.onBootstrap();

      expect(mocks.logger.error).toHaveBeenCalledTimes(1);
      expect(mocks.storage.createOrOverwriteFile).not.toHaveBeenCalled();
      await expectSyncDisabled();
    });

    it('should disable the cache when the folder is not writable', async () => {
      mocks.storage.createOrOverwriteFile.mockRejectedValue(new Error('EACCES'));

      await expect(sut.onBootstrap()).resolves.toBeUndefined();

      expect(mocks.logger.error).toHaveBeenCalledTimes(1);
      expect(mocks.logger.error).toHaveBeenCalledWith(expect.stringContaining('not writable'));
      await expectSyncDisabled();
    });

    it.each(['/data', '/data/thumbs/cache', '/'])(
      'should reject %s overlapping the media location',
      async (location) => {
        setEnv(location);

        await sut.onBootstrap();

        expect(mocks.logger.error).toHaveBeenCalledTimes(1);
        expect(mocks.storage.stat).not.toHaveBeenCalled();
        await expectSyncDisabled();
      },
    );

    it('should allow a sibling folder sharing the media location prefix', async () => {
      setEnv('/datacache');

      await sut.onBootstrap();

      expect(mocks.logger.error).not.toHaveBeenCalled();
      expect(mocks.logger.log).toHaveBeenCalledWith('Thumbnail cache enabled at /datacache');
    });
  });

  describe('schedule', () => {
    it('should schedule the sync at the nightly start time when holding the lock', async () => {
      mocks.database.tryLock.mockResolvedValue(true);
      await sut.onBootstrap();

      sut.onConfigInit({ newConfig: config('02:30') });

      expect(mocks.cron.create).toHaveBeenCalledWith({
        name: CronJob.ThumbnailCacheSync,
        expression: '30 2 * * *',
        start: true,
        onTick: expect.any(Function),
      });
    });

    it('should run the sync on each tick', async () => {
      mocks.database.tryLock.mockResolvedValue(true);
      await sut.onBootstrap();
      await vitest.waitFor(() => expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('copied 0')));
      sut.onConfigInit({ newConfig: defaults });

      mocks.cron.create.mock.calls[0][0].onTick();

      await vitest.waitFor(() => expect(mocks.assetJob.streamThumbnailCacheFiles).toHaveBeenCalledTimes(2));
    });

    it('should follow a changed nightly start time', async () => {
      mocks.database.tryLock.mockResolvedValue(true);
      await sut.onBootstrap();

      sut.onConfigUpdate({ newConfig: config('04:15'), oldConfig: defaults });

      expect(mocks.cron.update).toHaveBeenCalledWith({
        name: CronJob.ThumbnailCacheSync,
        expression: '15 4 * * *',
        start: true,
      });
    });

    it('should not schedule while the cache is disabled', () => {
      sut.onConfigInit({ newConfig: defaults });
      sut.onConfigUpdate({ newConfig: defaults, oldConfig: defaults });

      expect(mocks.cron.create).not.toHaveBeenCalled();
      expect(mocks.cron.update).not.toHaveBeenCalled();
    });
  });

  describe('onThumbnailCacheRequest', () => {
    it('should ignore misses while the cache is disabled', async () => {
      await sut.onThumbnailCacheRequest(row(assetA));

      expect(mocks.storage.copyFile).not.toHaveBeenCalled();
    });

    it('should copy the file atomically through a temporary file', async () => {
      await enable();
      const a = row(assetA);

      await sut.onThumbnailCacheRequest(a);

      const cachePath = getThumbnailCachePath('/cache', a);
      expect(mocks.storage.mkdirSync).toHaveBeenCalledWith(`/cache/ab/cd`);
      expect(mocks.storage.copyFile).toHaveBeenCalledWith(a.path, expect.stringMatching(/\.tmp-[0-9a-f]{8}$/));
      const tmp = mocks.storage.copyFile.mock.calls[0][1];
      expect(tmp.startsWith(cachePath)).toBe(true);
      expect(mocks.storage.rename).toHaveBeenCalledWith(tmp, cachePath);
    });

    it('should ignore files outside the media location', async () => {
      await enable();

      await sut.onThumbnailCacheRequest({ ...row(assetA), path: '/etc/passwd' });

      expect(mocks.storage.copyFile).not.toHaveBeenCalled();
    });

    it('should copy a missed file only once while a copy is running', async () => {
      await enable();
      const pending = deferred();
      mocks.storage.copyFile.mockReturnValue(pending.promise);

      const first = sut.onThumbnailCacheRequest(row(assetA));
      await sut.onThumbnailCacheRequest(row(assetA));
      pending.resolve();
      await first;

      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(1);
    });

    it('should skip misses beyond the concurrency limit', async () => {
      await enable();
      const pending = deferred();
      mocks.storage.copyFile.mockReturnValue(pending.promise);
      const ids = Array.from(
        { length: THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS + 1 },
        (_, i) => `abcd0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      );

      const running = ids.map((id) => sut.onThumbnailCacheRequest(row(id)));
      await vitest.waitFor(() =>
        expect(mocks.storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS),
      );
      pending.resolve();
      await Promise.all(running);

      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS);

      await sut.onThumbnailCacheRequest(row(ids.at(-1)!));
      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(THUMBNAIL_CACHE_MAX_CONCURRENT_FILLS + 1);
    });

    it('should not copy below the free-space limit and warn once until space recovers', async () => {
      await enable(10 * GIB);
      mocks.storage.checkDiskUsage.mockResolvedValue(usage(1 * GIB));

      await sut.onThumbnailCacheRequest(row(assetA));
      await sut.onThumbnailCacheRequest(row(assetB));

      expect(mocks.storage.copyFile).not.toHaveBeenCalled();
      expect(mocks.logger.warn).toHaveBeenCalledTimes(1);

      mocks.storage.checkDiskUsage.mockResolvedValue(usage(50 * GIB));
      await sut.onThumbnailCacheRequest(row(assetA));
      mocks.storage.checkDiskUsage.mockResolvedValue(usage(1 * GIB));
      await sut.onThumbnailCacheRequest(row(assetB));

      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(1);
      expect(mocks.logger.warn).toHaveBeenCalledTimes(2);
    });

    it('should clean up the temporary file and rate-limit warnings when copying fails', async () => {
      await enable();
      mocks.storage.copyFile.mockRejectedValue(new Error('EIO'));

      await expect(sut.onThumbnailCacheRequest(row(assetA))).resolves.toBeUndefined();
      await sut.onThumbnailCacheRequest(row(assetB));

      expect(mocks.storage.unlink).toHaveBeenCalledWith(expect.stringMatching(/\.tmp-[0-9a-f]{8}$/));
      expect(mocks.storage.rename).not.toHaveBeenCalled();
      expect(mocks.logger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('onJobSuccess', () => {
    const job = (name: JobName.AssetGenerateThumbnails | JobName.AssetEditThumbnailGeneration) => ({
      name,
      data: { id: assetA },
    });

    beforeEach(() => {
      mocks.storage.readdir.mockResolvedValue([
        `${assetA}_thumbnail_${oldUpdateId}.webp`,
        `${assetA}_thumbnail_edited_${oldUpdateId}.webp`,
        `${assetB}_thumbnail_${oldUpdateId}.webp`,
        'notes.txt',
      ]);
      mocks.assetJob.getThumbnailCacheFiles.mockResolvedValue([row(assetA)]);
    });

    it('should do nothing while the cache is disabled', async () => {
      await sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Success });

      expect(mocks.storage.readdir).not.toHaveBeenCalled();
      expect(mocks.assetJob.getThumbnailCacheFiles).not.toHaveBeenCalled();
    });

    it.each([JobName.AssetGenerateThumbnails, JobName.AssetEditThumbnailGeneration] as const)(
      'should delete the cached copies and copy the current thumbnails after %s',
      async (name) => {
        await enable();

        await sut.onJobSuccess({ job: job(name), response: JobStatus.Success });

        expect(mocks.storage.readdir).toHaveBeenCalledWith('/cache/ab/cd');
        expect(mocks.storage.unlink).toHaveBeenCalledTimes(2);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(`/cache/ab/cd/${assetA}_thumbnail_${oldUpdateId}.webp`);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(
          `/cache/ab/cd/${assetA}_thumbnail_edited_${oldUpdateId}.webp`,
        );
        expect(mocks.assetJob.getThumbnailCacheFiles).toHaveBeenCalledWith(assetA);
        expect(mocks.storage.rename).toHaveBeenCalledTimes(1);
        expect(mocks.storage.rename).toHaveBeenCalledWith(
          expect.any(String),
          getThumbnailCachePath('/cache', row(assetA)),
        );

        const lastUnlink = Math.max(...mocks.storage.unlink.mock.invocationCallOrder);
        expect(lastUnlink).toBeLessThan(mocks.assetJob.getThumbnailCacheFiles.mock.invocationCallOrder[0]);
        expect(lastUnlink).toBeLessThan(mocks.storage.copyFile.mock.invocationCallOrder[0]);
      },
    );

    it('should copy every current thumbnail row of the asset', async () => {
      await enable();
      const edited = {
        ...row(assetA),
        isEdited: true,
        path: `/data/thumbs/user/ab/cd/${assetA}_thumbnail_edited.webp`,
      };
      mocks.assetJob.getThumbnailCacheFiles.mockResolvedValue([row(assetA), edited]);

      await sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Success });

      expect(mocks.storage.rename).toHaveBeenCalledTimes(2);
      expect(mocks.storage.rename).toHaveBeenCalledWith(
        expect.any(String),
        getThumbnailCachePath('/cache', row(assetA)),
      );
      expect(mocks.storage.rename).toHaveBeenCalledWith(expect.any(String), getThumbnailCachePath('/cache', edited));
    });

    it('should leave no copy when copying the new thumbnail fails', async () => {
      await enable();
      mocks.storage.copyFile.mockRejectedValue(new Error('EIO'));

      await expect(
        sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Success }),
      ).resolves.toBeUndefined();

      expect(mocks.storage.unlink).toHaveBeenCalledWith(`/cache/ab/cd/${assetA}_thumbnail_${oldUpdateId}.webp`);
      expect(mocks.storage.rename).not.toHaveBeenCalled();
    });

    it('should not throw when the lookup fails', async () => {
      await enable();
      mocks.assetJob.getThumbnailCacheFiles.mockRejectedValue(new Error('db down'));

      await expect(
        sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Success }),
      ).resolves.toBeUndefined();
    });

    it('should ignore other jobs and unsuccessful runs', async () => {
      await enable();

      await sut.onJobSuccess({ job: { name: JobName.SmartSearch, data: { id: assetA } }, response: JobStatus.Success });
      await sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Skipped });
      await sut.onJobSuccess({ job: job(JobName.AssetGenerateThumbnails), response: JobStatus.Failed });

      expect(mocks.storage.readdir).not.toHaveBeenCalled();
      expect(mocks.assetJob.getThumbnailCacheFiles).not.toHaveBeenCalled();
    });
  });

  describe('sync', () => {
    it('should not start a second run while one is running', async () => {
      await enable();
      const pending = deferred();
      mocks.assetJob.streamThumbnailCacheFiles.mockImplementation(async function* () {
        await pending.promise;
        yield* [];
      });

      const first = sut.sync();
      await sut.sync();
      pending.resolve();
      await first;

      expect(mocks.assetJob.streamThumbnailCacheFiles).toHaveBeenCalledTimes(1);
    });

    it('should copy only missing thumbnails', async () => {
      await enable();
      const a = row(assetA);
      const b = row(assetB);
      mocks.assetJob.streamThumbnailCacheFiles.mockReturnValue(makeStream([a, b]));
      mocks.storage.checkFileExists.mockImplementation((path) =>
        Promise.resolve(path === getThumbnailCachePath('/cache', a)),
      );

      await expect(sut.sync()).resolves.toBeUndefined();

      expect(mocks.storage.copyFile).toHaveBeenCalledTimes(1);
      expect(mocks.storage.copyFile).toHaveBeenCalledWith(b.path, expect.stringContaining(`${assetB}_thumbnail_`));
      expect(mocks.storage.rename).toHaveBeenCalledWith(expect.any(String), getThumbnailCachePath('/cache', b));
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

      beforeEach(async () => {
        await enable();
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
        await expect(sut.sync()).resolves.toBeUndefined();

        expect(mocks.storage.unlink).toHaveBeenCalledTimes(3);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(old);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(deleted);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(staleTmp);
        expect(mocks.storage.removeEmptyDirs).toHaveBeenCalledWith('/cache');
        expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('pruned 3'));
      });

      it('should keep current, recently modified, foreign and non-file entries', async () => {
        await sut.sync();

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

        await expect(sut.sync()).resolves.toBeUndefined();

        expect(mocks.logger.warn).toHaveBeenCalledWith(expect.stringContaining('/cache/ab/cd'));
        expect(mocks.storage.unlink).toHaveBeenCalledTimes(1);
        expect(mocks.storage.unlink).toHaveBeenCalledWith(deleted);
      });

      it('should only delete files inside the cache root', async () => {
        await sut.sync();

        expect(mocks.storage.unlink).toHaveBeenCalled();
        for (const [path] of mocks.storage.unlink.mock.calls) {
          expect(path.startsWith('/cache/')).toBe(true);
        }
      });

      it('should continue pruning when a delete fails', async () => {
        mocks.storage.unlink.mockRejectedValueOnce(new Error('EBUSY'));

        await expect(sut.sync()).resolves.toBeUndefined();

        expect(mocks.storage.unlink).toHaveBeenCalledTimes(3);
        expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('pruned 2'));
      });
    });

    it('should not copy below the free-space limit but still prune', async () => {
      await enable(10 * GIB);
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

      await expect(sut.sync()).resolves.toBeUndefined();

      expect(mocks.storage.copyFile).not.toHaveBeenCalled();
      expect(mocks.storage.unlink).toHaveBeenCalledWith(old);
      expect(mocks.logger.log).toHaveBeenCalledWith(expect.stringContaining('copied 0, pruned 1'));
    });
  });
});
