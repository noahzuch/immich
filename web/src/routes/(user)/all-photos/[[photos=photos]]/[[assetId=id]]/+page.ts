// fork(all-photos): load after routes/(user)/favorites/[[photos=photos]]/[[assetId=id]]/+page.ts
import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  await authenticate(url);
  // Warm the album list for labels and the filter; a failure must never block the page (spec §10).
  void queryClient.prefetchQuery(getAllAlbumsQuery());
  const $t = await getFormatter();

  return {
    meta: {
      title: $t('all_photos'),
    },
  };
}) satisfies PageLoad;
