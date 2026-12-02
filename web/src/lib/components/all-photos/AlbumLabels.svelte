<!-- fork(all-photos): album label chips + owner name, rendered via <Timeline customThumbnailLayout> (spec §7) -->
<script lang="ts">
  import { getAlbumChips } from '#lib/components/all-photos/album-labels.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import type { AlbumResponseDto, UserResponseDto } from '@immich/sdk';
  import { Tooltip } from '@immich/ui';

  type Props = {
    asset: TimelineAsset;
    albumsById: ReadonlyMap<string, AlbumResponseDto>;
    /** Owner to show next to the chips; while labels are on, the page hides upstream's owner badge instead. */
    owner?: UserResponseDto;
    selected: boolean;
  };

  let { asset, albumsById, owner, selected }: Props = $props();

  const chips = $derived(getAlbumChips(asset.albumIds, albumsById));
  // the tooltip only adds information when some albums are hidden behind the "+N" chip
  const withTooltip = $derived(chips.overflow > 0 && !mediaQueryManager.pointerCoarse);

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
    class="pointer-events-none flex min-w-0 flex-wrap-reverse justify-end gap-1"
  >
    {#each [...chips.visible, ...(chips.overflow > 0 ? [`+${chips.overflow}`] : [])] as text, index (index)}
      <span
        data-testid="album-chip"
        class="text-white-shadow max-w-full truncate rounded-full bg-black/50 px-2 text-xs/5 font-medium text-white"
        >{text}</span
      >
    {/each}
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
    <!-- chips and owner share one bottom-right row; the left inset keeps clear of the favorite heart -->
    <div
      data-testid="album-labels-row"
      class={[
        'absolute inset-e-2 bottom-1 flex flex-wrap-reverse items-center justify-end gap-x-1',
        asset.isFavorite ? 'inset-s-10' : 'inset-s-2',
      ]}
    >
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
      {#if owner}
        <!-- same text style as upstream's owner badge in Thumbnail.svelte -->
        <p
          data-testid="album-labels-owner"
          class="text-white-shadow max-w-[50%] truncate p-1 text-xs font-medium text-white"
        >
          {owner.name}
        </p>
      {/if}
    </div>
  </div>
{/if}
