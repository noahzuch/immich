<!-- fork(all-photos): album label chips + owner name, rendered via <Timeline customThumbnailLayout> (spec §7) -->
<script lang="ts">
  import { getAlbumChips } from '#lib/components/all-photos/album-labels.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import type { AlbumResponseDto, UserResponseDto } from '@immich/sdk';
  import { Icon, Tooltip } from '@immich/ui';
  import { mdiAccount, mdiImageAlbum } from '@mdi/js';

  type Props = {
    asset: TimelineAsset;
    albumsById: ReadonlyMap<string, AlbumResponseDto>;
    /** Owner to show above the chips; while labels are on, the page hides upstream's owner badge instead. */
    owner?: UserResponseDto;
    selected: boolean;
  };

  let { asset, albumsById, owner, selected }: Props = $props();

  const chips = $derived(getAlbumChips(asset.albumIds, albumsById));
  // the tooltip only adds information when some albums are hidden behind the "+N" chip
  const withTooltip = $derived(chips.overflow > 0 && !mediaQueryManager.pointerCoarse);

  // owner-badge text style on a translucent pill — the only new styling (spec §7)
  const pill =
    'text-white-shadow inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-black/50 px-2 text-xs/5 font-medium text-white';

  let root = $state<HTMLElement>();
  let container = $state<HTMLElement>();
  let open = $state(false);

  // The overlay is pointer-transparent, so hover is tracked on the thumbnail cell (the overlay's parent element).
  $effect(() => {
    const cell = root?.parentElement;
    if (!cell || !withTooltip) {
      return;
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      open =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
    };
    const onPointerLeave = () => (open = false);
    cell.addEventListener('pointermove', onPointerMove);
    cell.addEventListener('pointerleave', onPointerLeave);
    return () => {
      cell.removeEventListener('pointermove', onPointerMove);
      cell.removeEventListener('pointerleave', onPointerLeave);
      open = false;
    };
  });
</script>

{#snippet chipList(props: Record<string, unknown> = {})}
  <div
    {...props}
    bind:this={container}
    data-testid="album-chips"
    class="pointer-events-none flex max-w-full min-w-0 flex-wrap-reverse justify-end gap-1"
  >
    {#each chips.visible as name, index (index)}
      <span data-testid="album-chip" class={pill}>
        <Icon icon={mdiImageAlbum} size="12" flipped class="shrink-0" aria-hidden="true" />
        <span class="truncate">{name}</span>
      </span>
    {/each}
    {#if chips.overflow > 0}
      <span data-testid="album-chip" class={pill}>+{chips.overflow}</span>
    {/if}
  </div>
{/snippet}

{#if chips.visible.length > 0 || owner}
  <div
    bind:this={root}
    data-testid="album-labels"
    class={[
      'pointer-events-none absolute inset-0 transition-transform select-none',
      { 'scale-[0.85] rounded-xl': selected },
    ]}
  >
    <!-- bottom-right stack: owner pill on top, album chips at the bottom; the favorite heart only narrows it from the left -->
    <div
      data-testid="album-labels-row"
      class={[
        'absolute inset-e-2 bottom-1 flex flex-col items-end gap-1',
        asset.isFavorite ? 'inset-s-10' : 'inset-s-2',
      ]}
    >
      {#if owner}
        <span data-testid="album-labels-owner" class={pill}>
          <Icon icon={mdiAccount} size="12" class="shrink-0" aria-hidden="true" />
          <span class="truncate">{owner.name}</span>
        </span>
      {/if}
      {#if chips.visible.length > 0}
        {#if withTooltip}
          <Tooltip text={chips.all.join(' · ')} bind:open>
            {#snippet child({ props })}
              {@render chipList(props)}
            {/snippet}
          </Tooltip>
        {:else}
          {@render chipList()}
        {/if}
      {/if}
    </div>
  </div>
{/if}
