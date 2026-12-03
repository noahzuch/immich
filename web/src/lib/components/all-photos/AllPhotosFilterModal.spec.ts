import TestWrapper from '#lib/components/TestWrapper.svelte';
import AllPhotosFilterModal from '#lib/components/all-photos/AllPhotosFilterModal.svelte';
import { defaultAllPhotosState, type AllPhotosState } from '#lib/components/all-photos/all-photos-state.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { albumViewSettings } from '#lib/stores/preferences.store.ts';
import { sortAlbums } from '#lib/utils/album-utils.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { AlbumUserRole } from '@immich/sdk';
import { get } from 'svelte/store';
import { expect, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../app.css';

const other = factory.user({ id: 'other-user', name: 'Other' });
const mine1 = factory.album({ id: 'mine-1', albumName: 'Mine One', updatedAt: '2024-01-01T00:00:00.000Z' });
const mine2 = factory.album({ id: 'mine-2', albumName: 'Mine Two', updatedAt: '2024-02-01T00:00:00.000Z' });
const sharedWithMe = factory.album({
  id: 'shared-1',
  albumName: 'Shared With Me',
  shared: true,
  updatedAt: '2024-03-01T00:00:00.000Z',
  albumUsers: [
    { role: AlbumUserRole.Owner, user: other },
    { role: AlbumUserRole.Editor, user: factory.user({ id: 'me-placeholder' }) },
  ],
});

const state = (overrides: Partial<AllPhotosState> = {}): AllPhotosState => ({
  ...defaultAllPhotosState,
  ...overrides,
});

const renderModal = (props: { state: AllPhotosState; onClose?: (state?: AllPhotosState) => void }) =>
  render(TestWrapper, {
    component: AllPhotosFilterModal,
    componentProps: { state: props.state, onClose: props.onClose ?? (() => {}) },
  });

const sharedCheckbox = () => page.getByRole('checkbox', { name: 'all_photos_include_shared_albums' });
const notInAlbumCheckbox = () => page.getByRole('checkbox', { name: 'not_in_any_album' });
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="all-photos-filter-album-row"]')];
const rowName = (row: HTMLElement) =>
  row
    .querySelector('label')
    ?.textContent?.replace(/\s*shared$/, '')
    .trim();

test.beforeEach(({ data }) => {
  authManager.setUser(data.user);
});

test('renders sections, album order and the shared marker (AC-22)', async ({ data }) => {
  data.addAlbums([mine1, mine2, sharedWithMe]);
  await renderModal({ state: state() });

  await expect.element(page.getByText('Mine One')).toBeVisible();
  await expect.element(page.getByRole('heading', { name: 'assets' })).toBeVisible();
  await expect.element(page.getByRole('heading', { name: 'albums' })).toBeVisible();
  await expect.element(sharedCheckbox()).toBeChecked();
  await expect.element(page.getByText('all_photos_include_shared_albums_description')).toBeVisible();

  const sorted = sortAlbums([mine1, mine2, sharedWithMe], {
    sortBy: get(albumViewSettings).sortBy,
    orderBy: get(albumViewSettings).sortOrder,
  });
  expect(rows().map((row) => rowName(row))).toEqual(['not_in_any_album', ...sorted.map(({ albumName }) => albumName)]);
  const marked = rows().filter((row) => row.querySelector('[aria-label="shared"]'));
  expect(marked.map((row) => rowName(row))).toEqual(['Shared With Me']);
});

test('pre-sets checkboxes from state', async ({ data }) => {
  data.addAlbums([mine1, mine2]);
  await renderModal({ state: state({ albumIds: ['mine-1'], notInAlbum: true, includeShared: false }) });

  await expect.element(page.getByRole('checkbox', { name: 'Mine One' })).toBeChecked();
  await expect.element(page.getByRole('checkbox', { name: 'Mine Two' })).not.toBeChecked();
  await expect.element(notInAlbumCheckbox()).toBeChecked();
  await expect.element(sharedCheckbox()).not.toBeChecked();
});

test('submits toggled albums and passes display flags through', async ({ data }) => {
  data.addAlbums([mine1, mine2]);
  const onClose = vi.fn();
  await renderModal({ state: state({ albumIds: ['mine-1'], showOwners: false, showLabels: true }), onClose });

  await page.getByRole('checkbox', { name: 'Mine Two' }).click();
  await page.getByRole('button', { name: /save/i }).click();

  expect(onClose).toHaveBeenCalledTimes(1);
  const result = onClose.mock.calls[0][0] as AllPhotosState;
  expect([...result.albumIds].sort()).toEqual(['mine-1', 'mine-2']);
  expect(result).toMatchObject({ includeShared: true, notInAlbum: false, showOwners: false, showLabels: true });
});

test('reset restores the filter defaults', async ({ data }) => {
  data.addAlbums([mine1, mine2]);
  const onClose = vi.fn();
  await renderModal({
    state: state({ albumIds: ['mine-1'], notInAlbum: true, includeShared: false, showOwners: false }),
    onClose,
  });

  await expect.element(page.getByText('Mine One')).toBeVisible();
  await page.getByRole('button', { name: 'reset' }).click();
  await page.getByRole('button', { name: /save/i }).click();

  expect(onClose).toHaveBeenCalledWith({
    includeShared: true,
    albumIds: [],
    notInAlbum: false,
    showOwners: false,
    showLabels: false,
  });
});

test('shows three skeleton rows while albums load', async ({ api }) => {
  api.on({ getAllAlbums: () => new Promise(() => {}) });
  await renderModal({ state: state() });

  await expect.element(notInAlbumCheckbox()).toBeVisible();
  expect(document.querySelectorAll('.animate-pulse')).toHaveLength(3);
  expect(rows()).toHaveLength(1);
});

test('still works when loading albums fails (AC-25)', async ({ api, logger }) => {
  api.on({ getAllAlbums: () => ({ status: 500, json: { message: 'boom', statusCode: 500 } }) });
  const onClose = vi.fn();
  await renderModal({ state: state(), onClose });

  await expect.element(page.getByText(/boom/)).toBeVisible();
  expect(rows().map((row) => rowName(row))).toEqual(['not_in_any_album']);
  await expect.element(notInAlbumCheckbox()).toBeVisible();

  await sharedCheckbox().click();
  await page.getByRole('button', { name: /save/i }).click();
  expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ includeShared: false }));
  expect(logger.error).toHaveBeenCalledWith(/handleError/);
});
