// fork(all-photos): album label chips, rendered via <Timeline customThumbnailLayout> (spec §7)
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import type { AlbumResponseDto } from '@immich/sdk';

export type AlbumChips = { visible: string[]; overflow: number; all: string[] };

const MAX_VISIBLE_CHIPS = 2;

export const getAlbumChips = (
  albumIds: string[] | undefined,
  albumsById: ReadonlyMap<string, AlbumResponseDto>,
): AlbumChips => {
  const albums = (albumIds ?? []).flatMap((id) => {
    const album = albumsById.get(id);
    return album ? [album] : [];
  });
  albums.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
  const all = albums.map(({ albumName }) => albumName);
  const visible = all.slice(0, MAX_VISIBLE_CHIPS);
  return { visible, overflow: all.length - visible.length, all };
};

export const hasBottomBadge = (asset: TimelineAsset, showsOwner: boolean): boolean => asset.isFavorite || showsOwner;
