// fork(all-photos): load after routes/(user)/favorites/[[photos=photos]]/[[assetId=id]]/+page.ts
import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  await authenticate(url);
  // Album ids in the URL are only trusted once the album list is known, so wait for it; a failure must never
  // block the page (spec §10). Without album ids just warm the cache for labels and the filter.
  if (url.searchParams.has('albums')) {
    await queryClient.ensureQueryData(getAllAlbumsQuery()).catch(() => undefined);
  } else {
    void queryClient.prefetchQuery(getAllAlbumsQuery());
  }
  const $t = await getFormatter();

  return {
    meta: {
      title: $t('all_photos'),
    },
  };
}) satisfies PageLoad;
