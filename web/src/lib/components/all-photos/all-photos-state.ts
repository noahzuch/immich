// fork(all-photos): view state of /all-photos lives only in the URL (spec §2)
import type { TimelineManagerOptions } from '#lib/managers/timeline-manager/types.ts';
import { AssetVisibility } from '@immich/sdk';

export const AllPhotosParam = {
  Shared: 'shared',
  Owners: 'owners',
  Labels: 'labels',
  Albums: 'albums',
  NotInAlbum: 'notInAlbum',
} as const;

export type AllPhotosState = {
  includeShared: boolean;
  showOwners: boolean;
  showLabels: boolean;
  albumIds: string[];
  notInAlbum: boolean;
};

export const defaultAllPhotosState: AllPhotosState = {
  includeShared: true,
  showOwners: true,
  showLabels: false,
  albumIds: [],
  notInAlbum: false,
};

const parseBoolean = (value: string | null, fallback: boolean, trueValue: string, falseValue: string) => {
  if (value === trueValue) {
    return true;
  }
  if (value === falseValue) {
    return false;
  }
  return fallback;
};

export const parseAllPhotosState = (params: URLSearchParams): AllPhotosState => ({
  includeShared: parseBoolean(params.get(AllPhotosParam.Shared), true, '1', '0'),
  showOwners: parseBoolean(params.get(AllPhotosParam.Owners), true, '1', '0'),
  showLabels: parseBoolean(params.get(AllPhotosParam.Labels), false, '1', '0'),
  albumIds: (params.get(AllPhotosParam.Albums) ?? '').split(',').filter(Boolean),
  notInAlbum: parseBoolean(params.get(AllPhotosParam.NotInAlbum), false, '1', '0'),
});

export const toAllPhotosUrl = (current: URL, state: AllPhotosState): URL => {
  const url = new URL(current);
  const { searchParams } = url;
  const set = (key: string, value: string | undefined) =>
    value === undefined ? searchParams.delete(key) : searchParams.set(key, value);

  set(AllPhotosParam.Shared, state.includeShared ? undefined : '0');
  set(AllPhotosParam.Owners, state.showOwners ? undefined : '0');
  set(AllPhotosParam.Labels, state.showLabels ? '1' : undefined);
  set(AllPhotosParam.Albums, state.albumIds.length > 0 ? state.albumIds.join(',') : undefined);
  set(AllPhotosParam.NotInAlbum, state.notInAlbum ? '1' : undefined);
  return url;
};

export const withValidAlbums = (state: AllPhotosState, knownAlbumIds: ReadonlySet<string>): AllPhotosState => ({
  ...state,
  albumIds: state.albumIds.filter((id) => knownAlbumIds.has(id)),
});

export const hasAlbumFilter = (state: AllPhotosState) => state.albumIds.length > 0 || state.notInAlbum;

export const isFilterActive = (state: AllPhotosState) => !state.includeShared || hasAlbumFilter(state);

/** Expects already-validated state (see `withValidAlbums`). Undefined keys are omitted on purpose. */
export const toTimelineOptions = (state: AllPhotosState): TimelineManagerOptions => {
  const options: TimelineManagerOptions = {
    visibility: AssetVisibility.Timeline,
    withStacked: true,
    withPartners: true,
  };
  if (state.includeShared) {
    options.withSharedAlbums = true;
  }
  if (state.albumIds.length > 0) {
    options.albumIds = state.albumIds;
  }
  if (state.notInAlbum) {
    options.isNotInAlbum = true;
  }
  if (state.showLabels || hasAlbumFilter(state)) {
    options.withAlbumIds = true;
  }
  return options;
};

export const matchesAlbumFilter = (state: AllPhotosState, assetAlbumIds: string[]): boolean => {
  if (!hasAlbumFilter(state)) {
    return true;
  }
  if (state.notInAlbum && assetAlbumIds.length === 0) {
    return true;
  }
  return state.albumIds.some((id) => assetAlbumIds.includes(id));
};
