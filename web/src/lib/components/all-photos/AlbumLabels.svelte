<!-- fork(all-photos): album label chips, rendered via <Timeline customThumbnailLayout> (spec §7) -->
<script lang="ts">
  import { getAlbumChips, hasBottomBadge } from '#lib/components/all-photos/album-labels.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { Tooltip } from '@immich/ui';
  import { onMount } from 'svelte';

  type Props = {
    asset: TimelineAsset;
    albumsById: ReadonlyMap<string, AlbumResponseDto>;
    showsOwner: boolean;
    selected: boolean;
  };

  let { asset, albumsById, showsOwner, selected }: Props = $props();

  const chips = $derived(getAlbumChips(asset.albumIds, albumsById));
  const offset = $derived(hasBottomBadge(asset, showsOwner) ? 'bottom-8' : 'bottom-1');

  let container = $state<HTMLElement>();
  let open = $state(false);

  // The overlay is pointer-transparent, so hover is tracked on the thumbnail cell (the parent element).
  onMount(() => {
    const cell = container?.parentElement ?? container?.closest('[data-testid="album-labels"]')?.parentElement;
    if (!cell) {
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
    };
  });
</script>

{#if chips.visible.length > 0}
  <div
    data-testid="album-labels"
    class={[
      'pointer-events-none absolute inset-0 transition-transform select-none',
      { 'scale-[0.85] rounded-xl': selected },
    ]}
  >
    <Tooltip text={mediaQueryManager.pointerCoarse ? undefined : chips.all.join(' · ')} bind:open>
      {#snippet child({ props })}
        <div
          {...props}
          bind:this={container}
          data-testid="album-chips"
          class="pointer-events-none absolute inset-s-2 inset-e-2 flex flex-wrap-reverse justify-end gap-1 {offset}"
        >
          {#each chips.visible as name (name)}
            <span
              data-testid="album-chip"
              class="text-white-shadow max-w-full truncate rounded-full bg-black/50 px-2 text-xs/5 font-medium text-white"
              >{name}</span
            >
          {/each}
          {#if chips.overflow > 0}
            <span
              data-testid="album-chip"
              class="text-white-shadow max-w-full truncate rounded-full bg-black/50 px-2 text-xs/5 font-medium text-white"
              >+{chips.overflow}</span
            >
          {/if}
        </div>
      {/snippet}
    </Tooltip>
  </div>
{/if}
