import {
  THUMBNAIL_CACHE_FILE_REGEX,
  THUMBNAIL_CACHE_TMP_REGEX,
  ThumbnailCacheFile,
  getCachedThumbnailPath,
  getThumbnailCacheAssetRegex,
  getThumbnailCachePath,
  getThumbnailCacheRoot,
} from 'src/utils/thumbnail-cache.js';
import { mockEnvData } from 'test/repositories/config.repository.mock.js';

const assetId = 'abcd1234-0000-4000-8000-000000000001';
const updateId = '11111111-1111-4111-8111-111111111111';
const file: ThumbnailCacheFile = {
  assetId,
  isEdited: false,
  updateId,
  path: `/data/thumbs/user/ab/cd/${assetId}_thumbnail.webp`,
};

const config = (location: string | undefined) => ({
  getEnv: () =>
    mockEnvData({ storage: { ignoreMountCheckErrors: false, thumbnailCache: { location, minFreeBytes: 0 } } }),
});

const repos = () => ({
  storage: { checkFileExists: vitest.fn() },
  websocket: { serverSend: vitest.fn() },
  logger: { debug: vitest.fn() },
});

describe('thumbnail cache utils', () => {
  describe('getThumbnailCacheRoot', () => {
    it('should return undefined when not configured', () => {
      expect(getThumbnailCacheRoot(config(undefined))).toBeUndefined();
      expect(getThumbnailCacheRoot(config(''))).toBeUndefined();
    });

    it('should normalize the location', () => {
      expect(getThumbnailCacheRoot(config('/cache/'))).toBe('/cache');
      expect(getThumbnailCacheRoot(config('/cache/sub/../thumbs'))).toBe('/cache/thumbs');
    });
  });

  describe('getThumbnailCachePath', () => {
    it('should build the versioned, sharded path', () => {
      const path = getThumbnailCachePath('/cache', file);
      expect(path).toBe(`/cache/ab/cd/${assetId}_thumbnail_${updateId}.webp`);
      expect(THUMBNAIL_CACHE_FILE_REGEX.test(path.split('/').at(-1)!)).toBe(true);
    });

    it('should mark edited thumbnails and keep the stored extension', () => {
      const path = getThumbnailCachePath('/cache', { ...file, isEdited: true, path: '/data/x/thumb.jpeg' });
      expect(path).toBe(`/cache/ab/cd/${assetId}_thumbnail_edited_${updateId}.jpeg`);
    });
  });

  describe('regexes', () => {
    it('should match only cache files of the given asset', () => {
      const own = getThumbnailCacheAssetRegex(assetId);
      expect(own.test(`${assetId}_thumbnail_${updateId}.webp`)).toBe(true);
      expect(own.test(`${assetId}_thumbnail_edited_${updateId}.webp`)).toBe(true);
      expect(own.test(`abcd1234-0000-4000-8000-000000000002_thumbnail_${updateId}.webp`)).toBe(false);
      expect(own.test(`${assetId}_thumbnail_${updateId}.webp.tmp-0a1b2c3d`)).toBe(false);
    });

    it('should recognize temporary files', () => {
      expect(THUMBNAIL_CACHE_TMP_REGEX.test(`${assetId}_thumbnail_${updateId}.webp.tmp-0a1b2c3d`)).toBe(true);
      expect(THUMBNAIL_CACHE_TMP_REGEX.test(`${assetId}_thumbnail_${updateId}.webp`)).toBe(false);
    });
  });

  describe('getCachedThumbnailPath', () => {
    it('should return the cached copy on a hit without reporting a miss', async () => {
      const deps = repos();
      deps.storage.checkFileExists.mockResolvedValue(true);

      await expect(getCachedThumbnailPath(deps, '/cache', file)).resolves.toBe(getThumbnailCachePath('/cache', file));
      expect(deps.storage.checkFileExists).toHaveBeenCalledWith(getThumbnailCachePath('/cache', file));
      expect(deps.websocket.serverSend).not.toHaveBeenCalled();
      expect(deps.logger.debug).toHaveBeenCalledWith(`Thumbnail cache hit ${assetId}`);
    });

    it('should return the stored path and report a miss', async () => {
      const deps = repos();
      deps.storage.checkFileExists.mockResolvedValue(false);

      await expect(getCachedThumbnailPath(deps, '/cache', file)).resolves.toBe(file.path);
      expect(deps.websocket.serverSend).toHaveBeenCalledWith('ThumbnailCacheRequest', file);
      expect(deps.logger.debug).toHaveBeenCalledWith(`Thumbnail cache miss ${assetId}`);
    });
  });
});
