import { Route } from '#lib/route.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import type { App } from '#test/medium/app.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import { AlbumUserRole, type AssetResponseDto } from '@immich/sdk';
import type { Page } from '@playwright/test';

// fork(all-photos): page flows of /all-photos that need a real browser and router (spec AC-10..AC-12, AC-30..AC-35)
const day = (index: number) => `2024-06-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`;
const asset = (index: number, overrides: Partial<AssetResponseDto> = {}) =>
  factory.asset({ fileCreatedAt: day(index), localDateTime: day(index), ...overrides });
const album = (albumName: string, createdAt: string) => factory.album({ albumName, createdAt });

const allPhotos = (search = '') => `${Route.allPhotos()}${search}`;

const seedAlbums = (data: MockData) => {
  const albumA = album('Album A', '2024-01-01T00:00:00.000Z');
  const albumB = album('Album B', '2024-02-01T00:00:00.000Z');
  const [inA, inB, loose] = [asset(0), asset(1), asset(2)];
  data.addAssets([inA, inB, loose]);
  data.addAlbums([albumA, albumB]).addToAlbum(albumA.id, inA).addToAlbum(albumB.id, inB);
  return { albumA, albumB, inA, inB, loose };
};

const createAllPhotos = (page: Page) => ({
  // The chip overlay is a sibling of the thumbnail inside the layout cell.
  chips: (target: { id: string }) => page.locator(`[data-asset-id="${target.id}"]`).getByTestId('album-chip'),
  labels: (target: { id: string }) => page.locator(`[data-asset-id="${target.id}"]`).getByTestId('album-labels'),
  tooltip: page.locator('[data-tooltip-content]'),
  // Owner names are drawn by the same overlay (owner pill), not by the upstream thumbnail badge.
  ownerName: (target: { id: string }, name: string) =>
    page.locator(`[data-asset-id="${target.id}"]`).getByTestId('album-labels-owner').getByText(name, { exact: true }),
  displayOption: async (name: string) => {
    await page.getByRole('button', { name: 'display_options', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  },
  applyAlbumFilter: async (albumName: string) => {
    await page.getByRole('button', { name: 'filters', exact: true }).click();
    await page.getByRole('dialog').getByRole('checkbox', { name: albumName }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'save', exact: true }).click();
  },
});

/** A websocket event is handled synchronously by the page; give it time to (not) show up. */
const expectNoThumbnailAfterUpload = async (
  page: Page,
  app: App,
  api: { emit: (event: string, payload: unknown) => void },
) => {
  const uploaded = asset(20);
  api.emit('on_upload_success', uploaded);
  await page.waitForTimeout(1000);
  await expect(app.timeline.thumbnail(uploaded)).toHaveCount(0);
};

test.describe('/all-photos', () => {
  test('viewer keeps the filter and label params (AC-10)', async ({ page, data, app }) => {
    const { albumA, inA, inB, loose } = seedAlbums(data);
    const search = `?albums=${albumA.id}&labels=1`;
    await page.goto(allPhotos(search));
    await expect(app.timeline.thumbnail(inA)).toBeVisible();

    await app.timeline.thumbnail(inA).click();
    await app.viewer.waitForAsset(inA);
    expect(new URL(page.url()).search).toBe(search);

    await app.viewer.backButton.click();
    await expect(app.viewer.root).toHaveCount(0);
    // Closing the viewer adds upstream's scroll anchor `at`; the filter and label params stay unchanged.
    await expect(page).toHaveURL(`${allPhotos(search)}&at=${inA.id}`);
    await expect(app.timeline.thumbnail(inA)).toBeVisible();
    await expect(app.timeline.thumbnails).toHaveCount(1);
    await expect(app.timeline.thumbnail(inB)).toHaveCount(0);
    await expect(app.timeline.thumbnail(loose)).toHaveCount(0);
  });

  test('ignores websocket uploads after load and after re-initialisation (AC-11)', async ({ page, data, api, app }) => {
    const { inA } = seedAlbums(data);
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos());
    await expect(app.timeline.thumbnail(inA)).toBeVisible();
    await expectNoThumbnailAfterUpload(page, app, api);

    await allPhotosPage.displayOption('show_album_labels');
    await expect(page).toHaveURL(allPhotos('?labels=1'));
    await expect(allPhotosPage.chips(inA)).toHaveText(['Album A']);
    await expectNoThumbnailAfterUpload(page, app, api);
  });

  test('favorite and delete update the timeline without reload (AC-12)', async ({ page, data, api, app }) => {
    const { inA, inB } = seedAlbums(data);
    await page.goto(allPhotos());

    await app.timeline.select(inA);
    await app.timeline.selectionBar.favoriteButton.click();
    await expect(app.timeline.favoriteIcon(inA)).toHaveCount(1);
    expect(api.updateAssets).toHaveBeenCalledWith({ body: { ids: [inA.id], isFavorite: true } });

    await app.timeline.select(inB);
    await app.timeline.selectionBar.trash();
    await expect(app.timeline.thumbnail(inB)).toHaveCount(0);
    expect(api.deleteAssets).toHaveBeenCalledWith({ body: { force: false, ids: [inB.id] } });
  });

  test('display options and filter dialog drive the real router', async ({ page, data, app }) => {
    const { albumB, inA, inB, loose } = seedAlbums(data);
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos());
    await expect(app.timeline.thumbnails).toHaveCount(3);
    await expect(allPhotosPage.chips(inA)).toHaveCount(0);

    await allPhotosPage.displayOption('show_album_labels');
    await expect(page).toHaveURL(allPhotos('?labels=1'));
    await expect(allPhotosPage.chips(inA)).toHaveText(['Album A']);
    await expect(allPhotosPage.chips(inB)).toHaveText(['Album B']);

    await allPhotosPage.applyAlbumFilter('Album B');
    await expect(page).toHaveURL(allPhotos(`?labels=1&albums=${albumB.id}`));
    await expect(app.timeline.thumbnail(inB)).toBeVisible();
    await expect(app.timeline.thumbnails).toHaveCount(1);
    await expect(app.timeline.thumbnail(inA)).toHaveCount(0);
    await expect(app.timeline.thumbnail(loose)).toHaveCount(0);
  });

  test('a click on a chip opens the viewer (AC-30)', async ({ page, data, app }) => {
    const { inA } = seedAlbums(data);
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos('?labels=1'));
    await expect(allPhotosPage.chips(inA)).toHaveText(['Album A']);

    const pointerEvents = await allPhotosPage
      .labels(inA)
      .evaluate((element) => getComputedStyle(element).pointerEvents);
    expect(pointerEvents).toBe('none');

    const box = (await allPhotosPage.chips(inA).first().boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await app.viewer.waitForAsset(inA);
  });

  test('hovering the chips lists all albums newest first (AC-31)', async ({ page, data }) => {
    const target = asset(0);
    const albums = [1, 5, 3, 2, 4].map((month) => album(`Album ${month}`, `2024-0${month}-01T00:00:00.000Z`));
    data.addAssets(target).addAlbums(albums);
    for (const { id } of albums) {
      data.addToAlbum(id, target);
    }
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos('?labels=1'));
    await expect(allPhotosPage.chips(target)).toHaveText(['Album 5', 'Album 4', '+3']);
    await expect(allPhotosPage.tooltip).toHaveCount(0);

    const box = (await allPhotosPage.chips(target).first().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    await expect(allPhotosPage.tooltip).toHaveText('Album 5 · Album 4 · Album 3 · Album 2 · Album 1');
  });

  test('shows the names of partner and shared-album owners (AC-33)', async ({ page, data, api, app }) => {
    const partner = factory.user({ name: 'Pat Partner' });
    const sharer = factory.user({ name: 'Sam Sharer' });
    const own = asset(0, { ownerId: data.user.id });
    const partnerAsset = asset(1, { ownerId: partner.id });
    const sharedAsset = asset(2, { ownerId: sharer.id });
    const sharedAlbum = factory.album({
      albumName: 'Shared',
      albumUsers: [
        { role: AlbumUserRole.Owner, user: sharer },
        { role: AlbumUserRole.Viewer, user: data.user },
      ],
    });
    data.addUsers([partner, sharer]).addAssets([own, partnerAsset, sharedAsset]);
    data.addAlbums(sharedAlbum).addToAlbum(sharedAlbum.id, sharedAsset);
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos());

    await expect(allPhotosPage.ownerName(partnerAsset, 'Pat Partner')).toBeVisible();
    await expect(allPhotosPage.ownerName(sharedAsset, 'Sam Sharer')).toBeVisible();
    await expect(app.timeline.thumbnail(own)).toBeVisible();
    await expect(allPhotosPage.ownerName(own, data.user.name)).toHaveCount(0);
    // D-46: every foreign owner name comes from one getUser call per distinct owner id, never for the current user.
    expect(api.getUser.calls).toHaveLength(2);
    expect(api.getUser.calls).toEqual(
      expect.arrayContaining([{ params: { id: partner.id } }, { params: { id: sharer.id } }]),
    );
    expect(api.getUser.calls).not.toContainEqual({ params: { id: data.user.id } });
  });

  test('loads an unknown owner once for all of their assets (AC-34)', async ({ page, data, api }) => {
    const stranger = factory.user({ name: 'Una Unknown' });
    const [first, second] = [asset(0, { ownerId: stranger.id }), asset(1, { ownerId: stranger.id })];
    data.addUsers(stranger).addAssets([first, second]);
    const allPhotosPage = createAllPhotos(page);
    await page.goto(allPhotos());

    await expect(allPhotosPage.ownerName(first, 'Una Unknown')).toBeVisible();
    await expect(allPhotosPage.ownerName(second, 'Una Unknown')).toBeVisible();
    expect(api.getUser.calls).toEqual([{ params: { id: stranger.id } }]);
  });

  test('a mixed selection only offers actions allowed for foreign assets (AC-35)', async ({ page, data, app }) => {
    const other = factory.user({ name: 'Otto Other' });
    const own = asset(0);
    const foreign = asset(1, { ownerId: other.id });
    // A third, unselected asset keeps the selection partial, so the bar offers select_all.
    data.addUsers(other).addAssets([own, foreign, asset(2)]);
    await page.goto(allPhotos());

    await app.timeline.select(own);
    await app.timeline.thumbnail(foreign).click();
    await expect(app.timeline.selected).toHaveCount(2);

    const label = (name: string) => page.getByLabel(name, { exact: true });
    await expect(label('share')).toBeVisible();
    await expect(label('add_to_album')).toBeVisible();
    await expect(label('download')).toBeVisible();
    await expect(label('select_all')).toBeVisible();
    await expect(app.timeline.selectionBar.favoriteButton).toHaveCount(0);
    await expect(label('menu')).toHaveCount(0);
  });
});
