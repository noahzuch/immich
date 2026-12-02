import { getAlbumChips, hasBottomBadge } from '#lib/components/all-photos/album-labels.ts';
import { factory } from '#test/unit/factories.ts';

const names = ['A2021', 'B2022', 'C2023', 'D2024', 'E2025'];
const albums = names.map((albumName, i) =>
  factory.album({ id: `album-${i}`, albumName, createdAt: `${2021 + i}-01-01T00:00:00.000Z` }),
);
const albumsById = new Map(albums.map((album) => [album.id, album]));

describe('getAlbumChips', () => {
  it('returns the single album', () => {
    expect(getAlbumChips(['album-1'], albumsById)).toEqual({ visible: ['B2022'], overflow: 0, all: ['B2022'] });
  });

  it('sorts newest first and shows two without overflow', () => {
    expect(getAlbumChips(['album-0', 'album-3'], albumsById)).toEqual({
      visible: ['D2024', 'A2021'],
      overflow: 0,
      all: ['D2024', 'A2021'],
    });
  });

  it('shows the two newest and counts overflow', () => {
    const chips = getAlbumChips(['album-0', 'album-1', 'album-2', 'album-3', 'album-4'], albumsById);
    expect(chips.visible).toEqual(['E2025', 'D2024']);
    expect(chips.overflow).toBe(3);
    expect(chips.all).toEqual(['E2025', 'D2024', 'C2023', 'B2022', 'A2021']);
  });

  it('returns no chips for empty or undefined ids', () => {
    expect(getAlbumChips([], albumsById).visible).toEqual([]);
    expect(getAlbumChips(undefined, albumsById).visible).toEqual([]);
  });

  it('ignores unknown ids', () => {
    expect(getAlbumChips(['nope'], albumsById)).toEqual({ visible: [], overflow: 0, all: [] });
    expect(getAlbumChips(['nope', 'album-0'], albumsById).all).toEqual(['A2021']);
  });
});

describe('hasBottomBadge', () => {
  it('is true for favorites or owner badge', () => {
    expect(hasBottomBadge(factory.timelineAsset({ isFavorite: true }), false)).toBe(true);
    expect(hasBottomBadge(factory.timelineAsset({ isFavorite: false }), true)).toBe(true);
    expect(hasBottomBadge(factory.timelineAsset({ isFavorite: false }), false)).toBe(false);
  });
});
