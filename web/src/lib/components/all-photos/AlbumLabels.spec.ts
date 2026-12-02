import TestWrapper from '#lib/components/TestWrapper.svelte';
import AlbumLabels from '#lib/components/all-photos/AlbumLabels.svelte';
import { factory } from '#test/unit/factories.ts';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../app.css';

const albums = ['A2021', 'B2022', 'C2023', 'D2024', 'E2025'].map((albumName, i) =>
  factory.album({ id: `album-${i}`, albumName, createdAt: `${2021 + i}-01-01T00:00:00.000Z` }),
);
const albumsById = new Map(albums.map((album) => [album.id, album]));
const allIds = albums.map(({ id }) => id);

const renderLabels = (props: { albumIds?: string[]; isFavorite?: boolean; showsOwner?: boolean; selected?: boolean }) =>
  render(TestWrapper, {
    component: AlbumLabels,
    componentProps: {
      asset: factory.timelineAsset({ albumIds: props.albumIds ?? allIds, isFavorite: props.isFavorite ?? false }),
      albumsById,
      showsOwner: props.showsOwner ?? false,
      selected: props.selected ?? false,
    },
  });

const chipTexts = (baseElement: HTMLElement) =>
  [...baseElement.querySelectorAll('[data-testid="album-chip"]')].map((chip) => chip.textContent?.trim());
const container = (baseElement: HTMLElement) => baseElement.querySelector('[data-testid="album-chips"]');
const root = (baseElement: HTMLElement) => baseElement.querySelector<HTMLElement>('[data-testid="album-labels"]')!;

describe('AlbumLabels', () => {
  it('shows two newest chips and an overflow chip', async () => {
    const { baseElement } = await renderLabels({});
    expect(chipTexts(baseElement)).toEqual(['E2025', 'D2024', '+3']);
  });

  it('shows a single chip without overflow chip', async () => {
    const { baseElement } = await renderLabels({ albumIds: ['album-1'] });
    expect(chipTexts(baseElement)).toEqual(['B2022']);
  });

  it('renders no chips for an asset without albums', async () => {
    const { baseElement } = await renderLabels({ albumIds: [] });
    expect(container(baseElement)).toBeNull();
  });

  it('sits above the badge row for favorites', async () => {
    const { baseElement } = await renderLabels({ isFavorite: true });
    expect(container(baseElement)).toHaveClass('bottom-8');
  });

  it('sits above the badge row when the owner is shown', async () => {
    const { baseElement } = await renderLabels({ showsOwner: true });
    expect(container(baseElement)).toHaveClass('bottom-8');
  });

  it('sits at the bottom without badges', async () => {
    const { baseElement } = await renderLabels({});
    expect(container(baseElement)).toHaveClass('bottom-1');
  });

  it('is transparent to pointer events', async () => {
    const { baseElement } = await renderLabels({});
    expect(getComputedStyle(root(baseElement)).pointerEvents).toBe('none');
  });

  it('scales with the selected thumbnail', async () => {
    const { baseElement } = await renderLabels({ selected: true });
    expect(root(baseElement)).toHaveClass('scale-[0.85]');
    expect(root(baseElement)).toHaveClass('rounded-xl');
  });

  it('is not scaled when not selected', async () => {
    const { baseElement } = await renderLabels({});
    expect(root(baseElement)).not.toHaveClass('scale-[0.85]');
  });
});

describe('AlbumLabels hover tooltip', () => {
  // the overlay's parent element is the thumbnail cell in the real timeline
  const renderInCell = async () => {
    const { baseElement } = await renderLabels({});
    return root(baseElement).parentElement!;
  };
  const move = (cell: HTMLElement, x: number, y: number) =>
    cell.dispatchEvent(
      new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true }),
    );

  it('shows all names while hovering the chips and hides on leave', async () => {
    const cell = await renderInCell();
    const rect = cell.querySelector('[data-testid="album-chips"]')!.getBoundingClientRect();
    move(cell, rect.left + 2, rect.top + 2);
    await expect.element(page.getByText('E2025 · D2024 · C2023 · B2022 · A2021')).toBeVisible();
    cell.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await expect.element(page.getByText('E2025 · D2024 · C2023 · B2022 · A2021')).not.toBeInTheDocument();
  });

  it('renders albums with identical names', async () => {
    const twins = [factory.album({ id: 'x', albumName: 'Same' }), factory.album({ id: 'y', albumName: 'Same' })];
    const { baseElement } = await render(TestWrapper, {
      component: AlbumLabels,
      componentProps: {
        asset: factory.timelineAsset({ albumIds: ['x', 'y'] }),
        albumsById: new Map(twins.map((a) => [a.id, a])),
        showsOwner: false,
        selected: false,
      },
    });
    expect(chipTexts(baseElement)).toEqual(['Same', 'Same']);
  });
});
