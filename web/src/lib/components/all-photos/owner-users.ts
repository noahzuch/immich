// fork(all-photos): owner names for the /all-photos timeline — one cached query per distinct owner (spec §6)
import type { TimelineMonth } from '#lib/managers/timeline-manager/timeline-month.svelte.ts';
import { getUser } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const getOwnerUserQuery = (id: string) =>
  queryOptions({
    queryKey: ['all-photos', 'user', id],
    queryFn: ({ signal }) => getUser({ id }, { signal }),
  });

/** Distinct owner ids of the loaded assets, without the current user, in first-seen order. */
export const collectOwnerIds = (months: ReadonlyArray<Pick<TimelineMonth, 'getAssets'>>, currentUserId: string) => {
  const ids = new Set<string>();
  for (const month of months) {
    for (const { ownerId } of month.getAssets()) {
      if (ownerId !== currentUserId) {
        ids.add(ownerId);
      }
    }
  }
  return [...ids];
};
