// fork(all-photos): upstream's owner badge uses the same pill + person icon as the All photos overlay (decision D-54)
import { userPreferencesManager } from '#lib/managers/user-preferences-manager.svelte.ts';
import { Route } from '#lib/route.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { AlbumUserRole } from '@immich/sdk';
import { afterEach, expect } from 'vitest';
import { page } from 'vitest/browser';
import '../../../../../../app.css';
import Page from './+page.svelte';
import { load } from './+page.ts';

afterEach(() => {
  userPreferencesManager.showAssetOwners = false;
});

test('shows asset owners on a shared album as a pill with a person icon', async ({ data, router, render, settle }) => {
  const editor = factory.user({ name: 'Eva Editor' });
  const editorAsset = factory.asset({ ownerId: editor.id, fileCreatedAt: '2026-06-10T12:00:00.000Z' });
  data.addUsers(editor);
  data.addAssets(editorAsset);
  const album = factory.album({
    shared: true,
    albumUsers: [
      { role: AlbumUserRole.Owner, user: data.user },
      { role: AlbumUserRole.Editor, user: editor },
    ],
  });
  data.addAlbums(album).addToAlbum(album.id, editorAsset);
  userPreferencesManager.showAssetOwners = true;

  await router.goto(Route.viewAlbum(album), { albumId: album.id });
  await render(Page, load);
  await settle();

  await expect.element(page.getByText('Eva Editor', { exact: true })).toBeVisible();
  const badge = page.getByTestId('asset-owner').element();
  expect(badge.textContent?.trim()).toBe('Eva Editor');
  expect(badge).toHaveClass('rounded-full');
  expect(badge).toHaveClass('bg-black/50');
  expect(badge.querySelector('svg')).not.toBeNull();
});
