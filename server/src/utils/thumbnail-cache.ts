import { extname, join, resolve } from 'node:path';
import type { ConfigRepository } from 'src/repositories/config.repository.js';
import type { LoggingRepository } from 'src/repositories/logging.repository.js';
import type { StorageRepository } from 'src/repositories/storage.repository.js';
import type { WebsocketRepository } from 'src/repositories/websocket.repository.js';

/** A thumbnail row as stored in `asset_file`, identifying one cache file. */
export type ThumbnailCacheFile = { assetId: string; isEdited: boolean; updateId: string; path: string };

export const THUMBNAIL_CACHE_FILE_REGEX = /^[0-9a-f-]{36}_thumbnail(_edited)?_[0-9a-f-]{36}\.[a-z0-9]+$/i;
export const THUMBNAIL_CACHE_TMP_REGEX = /\.tmp-[0-9a-f]{8}$/;

/** Absolute cache root from `IMMICH_THUMBNAIL_CACHE_LOCATION`, or `undefined` when the cache is not configured. */
export const getThumbnailCacheRoot = (configRepository: Pick<ConfigRepository, 'getEnv'>) => {
  const { location } = configRepository.getEnv().storage.thumbnailCache;
  return location ? resolve(location) : undefined;
};

/** `<root>/<id[0:2]>/<id[2:4]>/<assetId>_thumbnail[_edited]_<updateId>.<ext>` */
export const getThumbnailCachePath = (root: string, { assetId, isEdited, updateId, path }: ThumbnailCacheFile) => {
  const name = `${assetId}_thumbnail${isEdited ? '_edited' : ''}_${updateId}${extname(path)}`;
  return join(root, assetId.slice(0, 2), assetId.slice(2, 4), name);
};

/** Folder holding all cached thumbnails of one asset. */
export const getThumbnailCacheFolder = (root: string, assetId: string) =>
  join(root, assetId.slice(0, 2), assetId.slice(2, 4));

/** Matches every cached thumbnail file of one asset, edited or not. */
export const getThumbnailCacheAssetRegex = (assetId: string) =>
  new RegExp(String.raw`^${assetId}_thumbnail(_edited)?_[0-9a-f-]{36}\.[a-z0-9]+$`, 'i');

type CacheReadRepos = {
  storage: Pick<StorageRepository, 'checkFileExists'>;
  websocket: Pick<WebsocketRepository, 'serverSend'>;
  logger: Pick<LoggingRepository, 'debug'>;
};

// Read side of the thumbnail cache (API worker): returns the cached copy when it exists, otherwise the stored path.
// A miss is reported to the microservices worker, which copies the file (`ThumbnailCacheService`).
export const getCachedThumbnailPath = async (
  { storage, websocket, logger }: CacheReadRepos,
  root: string,
  file: ThumbnailCacheFile,
): Promise<string> => {
  const cachePath = getThumbnailCachePath(root, file);
  if (await storage.checkFileExists(cachePath)) {
    logger.debug(`Thumbnail cache hit ${file.assetId}`);
    return cachePath;
  }

  logger.debug(`Thumbnail cache miss ${file.assetId}`);
  websocket.serverSend('ThumbnailCacheRequest', file);
  return file.path;
};
