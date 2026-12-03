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

const owner = factory.user({ name: 'Anna' });

const renderLabels = (props: { albumIds?: string[]; isFavorite?: boolean; withOwner?: boolean; selected?: boolean }) =>
  render(TestWrapper, {
    component: AlbumLabels,
    componentProps: {
      asset: factory.timelineAsset({ albumIds: props.albumIds ?? allIds, isFavorite: props.isFavorite ?? false }),
      albumsById,
      owner: props.withOwner ? owner : undefined,
      selected: props.selected ?? false,
    },
  });

const chipTexts = (baseElement: HTMLElement) =>
  [...baseElement.querySelectorAll('[data-testid="album-chip"]')].map((chip) => chip.textContent?.trim());
const container = (baseElement: HTMLElement) => baseElement.querySelector('[data-testid="album-chips"]');
const row = (baseElement: HTMLElement) => baseElement.querySelector('[data-testid="album-labels-row"]');
const ownerName = (baseElement: HTMLElement) => baseElement.querySelector('[data-testid="album-labels-owner"]');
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

  it('stacks the owner pill above the chips, bottom right', async () => {
    const { baseElement } = await renderLabels({ withOwner: true });
    expect(ownerName(baseElement)?.textContent?.trim()).toBe('Anna');
    expect(row(baseElement)).toHaveClass('flex-col');
    expect(row(baseElement)).toHaveClass('items-end');
    expect(row(baseElement)).toHaveClass('bottom-1');
    // owner is the first item of the column, i.e. always on top of the chips
    expect(row(baseElement)?.firstElementChild).toBe(ownerName(baseElement));
    expect(row(baseElement)).toContainElement(container(baseElement) as HTMLElement);
  });

  it('renders the owner as a pill with a person icon and album chips with an album icon', async () => {
    const { baseElement } = await renderLabels({ withOwner: true });
    expect(ownerName(baseElement)).toHaveClass('rounded-full');
    expect(ownerName(baseElement)).toHaveClass('bg-black/50');
    expect(ownerName(baseElement)?.querySelector('svg')).not.toBeNull();
    const chips = [...baseElement.querySelectorAll('[data-testid="album-chip"]')];
    expect(chips.map((chip) => chip.querySelector('svg') !== null)).toEqual([true, true, false]);
  });

  it('shows the owner name for an asset without albums', async () => {
    const { baseElement } = await renderLabels({ albumIds: [], withOwner: true });
    expect(ownerName(baseElement)?.textContent?.trim()).toBe('Anna');
    expect(container(baseElement)).toBeNull();
  });

  it('renders nothing without albums and owner', async () => {
    const { baseElement } = await renderLabels({ albumIds: [] });
    expect(root(baseElement)).toBeNull();
  });

  it('stays at the bottom and leaves room for the favorite heart', async () => {
    const { baseElement } = await renderLabels({ isFavorite: true });
    expect(row(baseElement)).toHaveClass('bottom-1');
    expect(row(baseElement)).toHaveClass('inset-s-10');
  });

  it('uses the full width without favorite heart', async () => {
    const { baseElement } = await renderLabels({});
    expect(row(baseElement)).toHaveClass('bottom-1');
    expect(row(baseElement)).toHaveClass('inset-s-2');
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

  it('shows no tooltip when all albums are visible as chips', async () => {
    const { baseElement } = await renderLabels({ albumIds: ['album-0', 'album-1'] });
    const cell = root(baseElement).parentElement!;
    const rect = cell.querySelector('[data-testid="album-chips"]')!.getBoundingClientRect();
    move(cell, rect.left + 2, rect.top + 2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.querySelector('[data-tooltip-content]')).toBeNull();
    expect(page.getByText('B2022 · A2021').query()).toBeNull();
  });

  it('renders albums with identical names', async () => {
    const twins = [factory.album({ id: 'x', albumName: 'Same' }), factory.album({ id: 'y', albumName: 'Same' })];
    const { baseElement } = await render(TestWrapper, {
      component: AlbumLabels,
      componentProps: {
        asset: factory.timelineAsset({ albumIds: ['x', 'y'] }),
        albumsById: new Map(twins.map((a) => [a.id, a])),
        owner: undefined,
        selected: false,
      },
    });
    expect(chipTexts(baseElement)).toEqual(['Same', 'Same']);
  });
});
