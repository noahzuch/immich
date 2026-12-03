import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { setPage } from '#test/unit/mocks/app-state.svelte.ts';
import type { MockRouter } from '#test/unit/mocks/router.ts';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import '../../../../../app.css';
import Page from './+page.svelte';
import { load } from './+page.ts';

const filtersButton = () => page.getByRole('button', { name: 'filters', exact: true });
const displayOptionsButton = () => page.getByRole('button', { name: 'display_options', exact: true });
const menuItem = (name: string) => page.getByRole('menuitem', { name, exact: true });
const hasIndicator = () => filtersButton().element().querySelector('circle') !== null;
const thumbnail = (assetId: string) => document.querySelector(`[data-asset-id="${CSS.escape(assetId)}"]`);
const chipTexts = (assetId: string) =>
  [...(thumbnail(assetId)?.querySelectorAll('[data-testid="album-chip"]') ?? [])].map((chip) =>
    chip.textContent?.trim(),
  );

const albumA = factory.album({ id: 'album-a', albumName: 'Album A', createdAt: '2024-01-01T00:00:00.000Z' });
const albumB = factory.album({ id: 'album-b', albumName: 'Album B', createdAt: '2024-02-01T00:00:00.000Z' });
const asset = (overrides: Parameters<typeof factory.asset>[0] = {}) =>
  factory.asset({ fileCreatedAt: '2024-06-15T12:00:00.000Z', localDateTime: '2024-06-15T12:00:00.000Z', ...overrides });

/** The unit-tier `goto` only records the URL; this applies it to `page.url` like a real navigation would. */
const followNavigation = (router: MockRouter) => setPage({ url: router.url });

test('shows the title and exactly the filter and display options buttons (AC-5)', async ({
  router,
  render,
  settle,
}) => {
  await router.goto(Route.allPhotos());
  await render(Page, load);
  await settle();

  await expect.element(page.getByText('all_photos', { exact: true })).toBeVisible();
  expect(filtersButton().elements()).toHaveLength(1);
  expect(displayOptionsButton().elements()).toHaveLength(1);
});

test('loads partner and shared-album assets by default (AC-6)', async ({ router, render, settle, api }) => {
  await router.goto(Route.allPhotos());
  await render(Page, load);
  await settle();

  expect(api.getTimeBuckets).toHaveBeenCalledWith({
    params: expect.objectContaining({ withPartners: true, withSharedAlbums: true }),
  });
});

test('shared=0 leaves out shared-album assets (AC-7)', async ({ router, render, settle, api }) => {
  await router.goto(`${Route.allPhotos()}?shared=0`);
  await render(Page, load);
  await settle();

  expect(api.getTimeBuckets).toHaveBeenCalledWith({ params: expect.objectContaining({ withPartners: true }) });
  expect(api.getTimeBuckets).not.toHaveBeenCalledWith({
    params: expect.objectContaining({ withSharedAlbums: true }),
  });
});

describe('URL state (AC-8)', () => {
  test('hiding asset owners writes owners=0', async ({ router, render, settle }) => {
    await router.goto(Route.allPhotos());
    await render(Page, load);
    await settle();

    await displayOptionsButton().click();
    await menuItem('hide_asset_owners').click();

    expect(router.url.searchParams.get('owners')).toBe('0');
  });

  test('showing album labels writes labels=1', async ({ router, render, settle }) => {
    await router.goto(Route.allPhotos());
    await render(Page, load);
    await settle();

    await displayOptionsButton().click();
    await menuItem('show_album_labels').click();

    expect(router.url.searchParams.get('labels')).toBe('1');
  });

  test('applying the filter with one album writes albums=<id>', async ({ data, router, render, settle }) => {
    data.addAlbums(albumA);
    await router.goto(Route.allPhotos());
    await render(Page, load);
    await settle();

    await filtersButton().click();
    await page.getByRole('checkbox', { name: 'Album A' }).click();
    await page.getByRole('button', { name: /save/i }).click();

    expect(router.url.searchParams.get('albums')).toBe(albumA.id);
  });

  test('resetting the filter removes the filter params', async ({ data, router, render, settle }) => {
    data.addAlbums(albumA);
    await router.goto(`${Route.allPhotos()}?shared=0&albums=${albumA.id}&notInAlbum=1&labels=1`);
    await render(Page, load);
    await settle();

    await filtersButton().click();
    await page.getByRole('button', { name: 'reset', exact: true }).click();
    await page.getByRole('button', { name: /save/i }).click();

    expect(router.url.pathname).toBe(Route.allPhotos());
    expect([...router.url.searchParams.keys()]).toEqual(['labels']);
  });
});

describe('filter indicator (AC-23)', () => {
  for (const search of ['?shared=0', `?albums=${albumA.id}`, '?notInAlbum=1']) {
    test(`shows the indicator for ${search}`, async ({ data, router, render, settle }) => {
      data.addAlbums(albumA);
      await router.goto(`${Route.allPhotos()}${search}`);
      await render(Page, load);
      await settle();

      expect(hasIndicator()).toBe(true);
    });
  }

  for (const search of ['', '?albums=unknown-album']) {
    test(`shows no indicator for "${search}"`, async ({ data, router, render, settle }) => {
      data.addAlbums(albumA);
      await router.goto(`${Route.allPhotos()}${search}`);
      await render(Page, load);
      await settle();

      expect(hasIndicator()).toBe(false);
    });
  }
});

test('only sends known album ids (AC-24)', async ({ data, router, render, settle, api }) => {
  data.addAlbums(albumA);
  await router.goto(`${Route.allPhotos()}?albums=${albumA.id},unknown-album`);
  await render(Page, load);
  await settle();

  expect(api.getTimeBuckets).toHaveBeenCalledWith({ params: expect.objectContaining({ albumIds: [albumA.id] }) });
  expect(api.getTimeBuckets).not.toHaveBeenCalledWith({
    params: expect.objectContaining({ albumIds: expect.arrayContaining(['unknown-album']) }),
  });
});

test('a cold load of a filtered URL never requests an unfiltered timeline (F1)', async ({
  data,
  router,
  render,
  settle,
  api,
}) => {
  data.addAlbums(albumA);
  // A slow album list is what exposes the unfiltered request while the page waits for it.
  api.on({
    getAllAlbums: async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { json: [albumA] };
    },
  });
  await router.goto(`${Route.allPhotos()}?albums=${albumA.id}`);
  await render(Page, load);
  // The load blocks on the album list, so the page never renders with unvalidated album ids.
  expect(queryClient.getQueryData(getAllAlbumsQuery().queryKey)).toEqual([albumA]);
  await settle();

  expect(api.getTimeBuckets.calls.length).toBeGreaterThan(0);
  for (const call of api.getTimeBuckets.calls) {
    expect(call.params).toEqual(expect.objectContaining({ withPartners: true, albumIds: [albumA.id] }));
  }
});

test('the filter button still opens the dialog when albums fail to load (AC-25)', async ({
  api,
  router,
  render,
  settle,
  logger,
}) => {
  api.on({ getAllAlbums: () => ({ status: 500, json: { message: 'boom', statusCode: 500 } }) });
  await router.goto(Route.allPhotos());
  await render(Page, load);
  await settle();

  await expect.element(filtersButton()).toBeEnabled();
  await filtersButton().click();

  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(logger.error).toHaveBeenCalledWith(/handleError/);
  await page.getByRole('button', { name: 'cancel', exact: true }).click();
});

describe('empty state (AC-26)', () => {
  test('offers a reset when the filter matches nothing', async ({ data, api, router, render, settle }) => {
    data.addAlbums(albumA);
    api.on({ getTimeBuckets: () => ({ json: [] }) });
    await router.goto(`${Route.allPhotos()}?albums=${albumA.id}`);
    await render(Page, load);
    await settle();

    await expect.element(page.getByText('no_photos_match_filter')).toBeVisible();
    await page.getByRole('button', { name: 'reset_filter', exact: true }).click();

    expect(router.url.searchParams.has('albums')).toBe(false);
  });

  test('shows the upstream placeholder without a filter', async ({ api, router, render, settle }) => {
    api.on({ getTimeBuckets: () => ({ json: [] }) });
    await router.goto(Route.allPhotos());
    await render(Page, load);
    await settle();

    await expect.element(page.getByText('no_assets_message')).toBeVisible();
    await expect.element(page.getByText('no_photos_match_filter')).not.toBeInTheDocument();
  });
});

describe('album events (AC-32)', () => {
  test('adding to an album updates the chips', async ({ data, router, render, settle }) => {
    const x = asset();
    data.addAssets(x);
    data.addAlbums([albumA, albumB]).addToAlbum(albumA.id, x);
    await router.goto(`${Route.allPhotos()}?labels=1`);
    await render(Page, load);
    await settle();
    await expect.poll(() => chipTexts(x.id)).toEqual(['Album A']);

    eventManager.emit('AlbumAddAssets', { assetIds: [x.id], albumIds: [albumB.id] });

    await expect.poll(() => chipTexts(x.id)).toEqual(['Album B', 'Album A']);
  });

  test('adding to an album removes the asset under "not in any album"', async ({ data, router, render, settle }) => {
    const x = asset();
    const y = asset();
    data.addAssets([x, y]);
    data.addAlbums(albumA);
    await router.goto(`${Route.allPhotos()}?notInAlbum=1`);
    await render(Page, load);
    await settle();
    await expect.poll(() => thumbnail(x.id)).not.toBeNull();

    eventManager.emit('AlbumAddAssets', { assetIds: [x.id], albumIds: [albumA.id] });

    await expect.poll(() => thumbnail(x.id)).toBeNull();
    expect(thumbnail(y.id)).not.toBeNull();
  });

  test('removing from the filtered album removes the asset', async ({ data, router, render, settle }) => {
    const x = asset();
    const y = asset();
    data.addAssets([x, y]);
    data.addAlbums(albumA).addToAlbum(albumA.id, [x, y]);
    await router.goto(`${Route.allPhotos()}?albums=${albumA.id}`);
    await render(Page, load);
    await settle();
    await expect.poll(() => thumbnail(x.id)).not.toBeNull();

    eventManager.emit('AlbumRemoveAssets', { assetIds: [x.id], albumIds: [albumA.id] });

    await expect.poll(() => thumbnail(x.id)).toBeNull();
    expect(thumbnail(y.id)).not.toBeNull();
  });
});

test('hiding asset owners hides the partner name (AC-34a)', async ({ data, router, render, settle, api }) => {
  const partner = factory.user({ name: 'Pat Partner' });
  data.addUsers(partner);
  data.addAssets([asset({ ownerId: partner.id }), asset({ ownerId: partner.id }), asset({ ownerId: data.user.id })]);
  await router.goto(Route.allPhotos());
  await render(Page, load);
  await settle();
  await expect.poll(() => page.getByText('Pat Partner').elements()).toHaveLength(2);
  expect(api.getUser.calls).toEqual([{ params: { id: partner.id } }]);

  await displayOptionsButton().click();
  await menuItem('hide_asset_owners').click();
  expect(router.url.searchParams.get('owners')).toBe('0');
  followNavigation(router);
  await settle();

  await expect.element(page.getByText('Pat Partner')).not.toBeInTheDocument();
});

test('with album labels on, the owner name is shown once, stacked with the chips', async ({
  data,
  router,
  render,
  settle,
}) => {
  const partner = factory.user({ name: 'Pat Partner' });
  const album = factory.album({ albumName: 'Trip' });
  const partnerAsset = asset({ ownerId: partner.id, isFavorite: false });
  data.addUsers(partner);
  data.addAssets([partnerAsset, asset({ ownerId: data.user.id })]).addAlbums(album);
  data.addToAlbum(album.id, partnerAsset);
  await router.goto(`${Route.allPhotos()}?labels=1`);
  await render(Page, load);
  await settle();

  await expect.poll(() => page.getByText('Pat Partner').elements()).toHaveLength(1);
  const owner = page.getByTestId('album-labels-owner').element();
  expect(owner.textContent?.trim()).toBe('Pat Partner');
  expect(
    owner.closest('[data-testid="album-labels-row"]')?.querySelector('[data-testid="album-chip"]')?.textContent?.trim(),
  ).toBe('Trip');
});

test('with album labels off, owners still get the pill and no album chips are shown', async ({
  data,
  router,
  render,
  settle,
}) => {
  const partner = factory.user({ name: 'Pat Partner' });
  const album = factory.album({ albumName: 'Trip' });
  const partnerAsset = asset({ ownerId: partner.id });
  data.addUsers(partner);
  data.addAssets([partnerAsset, asset({ ownerId: data.user.id })]).addAlbums(album);
  data.addToAlbum(album.id, partnerAsset);
  // the album filter makes the page request album ids although labels are off
  await router.goto(`${Route.allPhotos()}?albums=${album.id}`);
  await render(Page, load);
  await settle();

  await expect.poll(() => page.getByText('Pat Partner').elements()).toHaveLength(1);
  expect(page.getByTestId('album-labels-owner').element().textContent?.trim()).toBe('Pat Partner');
  expect(document.querySelector('[data-testid="album-chip"]')).toBeNull();
});
