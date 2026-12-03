import { collectOwnerIds, getOwnerUserQuery } from '#lib/components/all-photos/owner-users.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { factory } from '#test/unit/factories.ts';

const month = (...ownerIds: string[]) => ({
  getAssets: (): TimelineAsset[] => ownerIds.map((ownerId) => factory.timelineAsset({ ownerId })),
});

describe('collectOwnerIds', () => {
  it('returns distinct owner ids in first-seen order without the current user', () => {
    expect(collectOwnerIds([month('me', 'b', 'a'), month('b', 'me', 'c', 'a')], 'me')).toEqual(['b', 'a', 'c']);
  });

  it('returns nothing without loaded assets', () => {
    expect(collectOwnerIds([month(), month('me')], 'me')).toEqual([]);
  });
});

describe('getOwnerUserQuery', () => {
  it('uses one fork query key per user id', () => {
    expect(getOwnerUserQuery('user-1').queryKey).toEqual(['all-photos', 'user', 'user-1']);
  });
});
