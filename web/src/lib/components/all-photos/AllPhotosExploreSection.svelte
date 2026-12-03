<script lang="ts">
  import type { AllPhotosPreviewAsset } from '#lib/components/all-photos/all-photos-preview.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { AssetMediaSize } from '@immich/sdk';
  import { t } from 'svelte-i18n';

  interface Props {
    assets: AllPhotosPreviewAsset[];
  }

  let { assets }: Props = $props();
</script>

<!-- fork(all-photos): markup copied from the "Recently added" row in routes/(user)/explore/+page.svelte -->
<div class="mt-2 mb-6">
  <div class="flex justify-between">
    <p class="mb-4 font-medium dark:text-immich-dark-fg">{$t('all_photos')}</p>
    <a
      href={Route.allPhotos()}
      class="pe-4 text-sm font-medium hover:text-immich-primary dark:text-immich-dark-fg dark:hover:text-immich-dark-primary"
      draggable="false"
    >
      {$t('view_all')}
    </a>
  </div>
  <div class="flex h-24 max-w-fit flex-wrap gap-x-1 overflow-hidden md:h-42">
    {#each assets as asset (asset.id)}
      <a href={Route.allPhotos()} class="relative h-full flex-auto" draggable="false">
        <img
          data-testid="all-photos-explore-thumbnail"
          src={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Thumbnail })}
          alt={$t(asset.isImage ? 'image' : 'video')}
          class="size-full min-w-max rounded-xl object-cover"
        />
      </a>
    {/each}
  </div>
</div>
