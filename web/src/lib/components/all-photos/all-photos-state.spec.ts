import {
  defaultAllPhotosState,
  hasAlbumFilter,
  isFilterActive,
  matchesAlbumFilter,
  parseAllPhotosState,
  toAllPhotosUrl,
  toTimelineOptions,
  withValidAlbums,
  type AllPhotosState,
} from '#lib/components/all-photos/all-photos-state.ts';
import { AssetVisibility } from '@immich/sdk';

const state = (overrides: Partial<AllPhotosState> = {}): AllPhotosState => ({ ...defaultAllPhotosState, ...overrides });

describe('all-photos-state', () => {
  describe('parseAllPhotosState', () => {
    it('returns defaults for empty params', () => {
      expect(parseAllPhotosState(new URLSearchParams())).toEqual(defaultAllPhotosState);
    });

    it('parses all params', () => {
      expect(parseAllPhotosState(new URLSearchParams('shared=0&owners=0&labels=1&albums=a,b&notInAlbum=1'))).toEqual({
        includeShared: false,
        showOwners: false,
        showLabels: true,
        albumIds: ['a', 'b'],
        notInAlbum: true,
      });
    });

    it('treats empty albums as none', () => {
      expect(parseAllPhotosState(new URLSearchParams('albums=')).albumIds).toEqual([]);
    });

    it('falls back to default for unknown values', () => {
      expect(parseAllPhotosState(new URLSearchParams('shared=yes&owners=2&labels=x&notInAlbum=true'))).toEqual(
        defaultAllPhotosState,
      );
    });
  });

  describe('toAllPhotosUrl', () => {
    it('removes deviations for default state and keeps other params', () => {
      const url = toAllPhotosUrl(new URL('http://x/all-photos?at=1&shared=0'), defaultAllPhotosState);
      expect(url.search).toBe('?at=1');
    });

    it('does not mutate the current url', () => {
      const current = new URL('http://x/all-photos?shared=0');
      toAllPhotosUrl(current, defaultAllPhotosState);
      expect(current.search).toBe('?shared=0');
    });

    it('writes deviations', () => {
      const url = toAllPhotosUrl(
        new URL('http://x/all-photos'),
        state({ includeShared: false, showOwners: false, showLabels: true, albumIds: ['a', 'b'], notInAlbum: true }),
      );
      expect(url.searchParams.get('shared')).toBe('0');
      expect(url.searchParams.get('owners')).toBe('0');
      expect(url.searchParams.get('labels')).toBe('1');
      expect(url.searchParams.get('albums')).toBe('a,b');
      expect(url.searchParams.get('notInAlbum')).toBe('1');
    });

    it.each([
      state(),
      state({ includeShared: false, albumIds: ['a'] }),
      state({ showOwners: false, showLabels: true, albumIds: ['a', 'b'], notInAlbum: true }),
    ])('round-trips %j', (sample) => {
      const url = toAllPhotosUrl(new URL('http://x/all-photos'), sample);
      expect(parseAllPhotosState(url.searchParams)).toEqual(sample);
    });
  });

  it('withValidAlbums drops unknown ids', () => {
    expect(withValidAlbums(state({ albumIds: ['a', 'x'] }), new Set(['a'])).albumIds).toEqual(['a']);
  });

  it('isFilterActive / hasAlbumFilter', () => {
    expect(isFilterActive(defaultAllPhotosState)).toBe(false);
    expect(isFilterActive(state({ includeShared: false }))).toBe(true);
    expect(isFilterActive(state({ albumIds: ['a'] }))).toBe(true);
    expect(isFilterActive(state({ notInAlbum: true }))).toBe(true);
    expect(isFilterActive(state({ showOwners: false, showLabels: true }))).toBe(false);
    expect(hasAlbumFilter(defaultAllPhotosState)).toBe(false);
    expect(hasAlbumFilter(state({ albumIds: ['a'] }))).toBe(true);
    expect(hasAlbumFilter(state({ notInAlbum: true }))).toBe(true);
  });

  describe('toTimelineOptions', () => {
    it('default has no album keys', () => {
      expect(toTimelineOptions(defaultAllPhotosState)).toStrictEqual({
        visibility: AssetVisibility.Timeline,
        withStacked: true,
        withPartners: true,
        withSharedAlbums: true,
      });
    });

    it('omits withSharedAlbums when shared is off', () => {
      expect(toTimelineOptions(state({ includeShared: false }))).not.toHaveProperty('withSharedAlbums');
    });

    it('labels request albumIds', () => {
      expect(toTimelineOptions(state({ showLabels: true }))).toMatchObject({ withAlbumIds: true });
    });

    it('album filter', () => {
      const options = toTimelineOptions(state({ albumIds: ['a'] }));
      expect(options).toMatchObject({ albumIds: ['a'], withAlbumIds: true });
      expect(options).not.toHaveProperty('isNotInAlbum');
    });

    it('not in album', () => {
      const options = toTimelineOptions(state({ notInAlbum: true }));
      expect(options).toMatchObject({ isNotInAlbum: true, withAlbumIds: true });
      expect(options).not.toHaveProperty('albumIds');
    });
  });

  describe('matchesAlbumFilter', () => {
    it('matches everything without album filter', () => {
      expect(matchesAlbumFilter(defaultAllPhotosState, [])).toBe(true);
      expect(matchesAlbumFilter(defaultAllPhotosState, ['z'])).toBe(true);
    });

    it('matches selected albums', () => {
      const s = state({ albumIds: ['A'] });
      expect(matchesAlbumFilter(s, ['A', 'B'])).toBe(true);
      expect(matchesAlbumFilter(s, ['B'])).toBe(false);
      expect(matchesAlbumFilter(s, [])).toBe(false);
    });

    it('notInAlbum matches only assets without albums', () => {
      const s = state({ notInAlbum: true });
      expect(matchesAlbumFilter(s, [])).toBe(true);
      expect(matchesAlbumFilter(s, ['A'])).toBe(false);
    });

    it('union of both', () => {
      const s = state({ albumIds: ['A'], notInAlbum: true });
      expect(matchesAlbumFilter(s, [])).toBe(true);
      expect(matchesAlbumFilter(s, ['A', 'B'])).toBe(true);
      expect(matchesAlbumFilter(s, ['B'])).toBe(false);
    });
  });
});
