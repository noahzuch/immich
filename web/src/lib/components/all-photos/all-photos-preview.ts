// fork(all-photos): newest assets for the Explore entry section; never rejects
import { defaultAllPhotosState, toTimelineOptions } from '#lib/components/all-photos/all-photos-state.ts';
import { getTimeBucket, getTimeBuckets } from '@immich/sdk';

export type AllPhotosPreviewAsset = { id: string; isImage: boolean };

const previewSize = 12;
const maxBuckets = 3;

export const loadAllPhotosPreview = async (): Promise<AllPhotosPreviewAsset[]> => {
  try {
    const options = toTimelineOptions(defaultAllPhotosState);
    const buckets = await getTimeBuckets(options);
    const assets: AllPhotosPreviewAsset[] = [];
    for (const { timeBucket } of buckets.slice(0, maxBuckets)) {
      const bucket = await getTimeBucket({ ...options, timeBucket });
      for (const [index, id] of bucket.id.entries()) {
        assets.push({ id, isImage: bucket.isImage[index] });
        if (assets.length === previewSize) {
          return assets;
        }
      }
    }
    return assets;
  } catch {
    return [];
  }
};
