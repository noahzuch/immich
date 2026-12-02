// fork(album-picker-shared): "Add photos" also offers assets from albums shared with the user
import { Route } from '#lib/route.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { AlbumUserRole } from '@immich/sdk';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

test('the add-photos picker includes assets from albums shared with the user', async ({
  data,
  router,
  render,
  settle,
  api,
}) => {
  const ownAsset = factory.asset({ fileCreatedAt: '2026-06-10T12:00:00.000Z' });
  data.addAssets(ownAsset);
  const album = factory.album({ albumUsers: [{ role: AlbumUserRole.Owner, user: data.user }] });
  data.addAlbums(album).addToAlbum(album.id, ownAsset);
  await router.goto(Route.viewAlbum(album), { albumId: album.id });
  await render(Page, load);
  await settle();

  await page.getByRole('button', { name: 'add_photos', exact: true }).click();
  await settle();

  expect(api.getTimeBuckets).toHaveBeenCalledWith({
    params: expect.objectContaining({ visibility: 'timeline', withPartners: true, withSharedAlbums: true }),
  });
});
