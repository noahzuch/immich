<script lang="ts">
  // fork(all-photos): filter dialog, composed after modals/PeopleFilterModal.svelte
  import type { AllPhotosState } from '#lib/components/all-photos/all-photos-state.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { albumViewSettings } from '#lib/stores/preferences.store.ts';
  import { sortAlbums } from '#lib/utils/album-utils.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AlbumUserRole, type AlbumResponseDto } from '@immich/sdk';
  import { Button, Checkbox, FormModal, Icon, Label, Stack, Text } from '@immich/ui';
  import { mdiShareVariantOutline, mdiTune } from '@mdi/js';
  import { createQuery } from '@tanstack/svelte-query';
  import { untrack } from 'svelte';
  import { t } from 'svelte-i18n';

  type Props = {
    state: AllPhotosState;
    onClose: (state?: AllPhotosState) => void;
  };

  let { state: initial, onClose }: Props = $props();

  let includeShared = $state(untrack(() => initial.includeShared));
  let albumIds = $state(untrack(() => [...initial.albumIds]));
  let notInAlbum = $state(untrack(() => initial.notInAlbum));

  const query = createQuery(getAllAlbumsQuery, () => queryClient);
  const albums = $derived(
    sortAlbums(query.data ?? [], { sortBy: $albumViewSettings.sortBy, orderBy: $albumViewSettings.sortOrder }),
  );

  $effect(() => {
    if (query.isError) {
      untrack(() => handleError(query.error, $t('errors.something_went_wrong')));
    }
  });

  const isSharedWithMe = (album: AlbumResponseDto) =>
    album.albumUsers.every(({ role, user }) => role !== AlbumUserRole.Owner || user.id !== authManager.user.id);

  const toggleAlbum = (id: string, checked: boolean) => {
    albumIds = checked ? [...albumIds, id] : albumIds.filter((albumId) => albumId !== id);
  };

  const onReset = () => {
    includeShared = true;
    albumIds = [];
    notInAlbum = false;
  };

  const onSubmit = () => {
    onClose({ ...initial, includeShared, albumIds, notInAlbum });
  };
</script>

<FormModal title={$t('filters')} icon={mdiTune} {onClose} {onSubmit} size="small">
  <Stack gap={6}>
    <Stack gap={3}>
      <Text size="small" fontWeight="semi-bold" role="heading" aria-level={3}>{$t('assets')}</Text>
      <div class="flex items-center justify-between gap-2">
        <div class="flex flex-col">
          <Label id="all-photos-filter-shared-label" for="all-photos-filter-shared">
            {$t('all_photos_include_shared_albums')}
          </Label>
          <Text size="small" color="muted">{$t('all_photos_include_shared_albums_description')}</Text>
        </div>
        <Checkbox
          id="all-photos-filter-shared"
          aria-labelledby="all-photos-filter-shared-label"
          bind:checked={includeShared}
        />
      </div>
    </Stack>

    <Stack gap={3}>
      <Text size="small" fontWeight="semi-bold" role="heading" aria-level={3}>{$t('albums')}</Text>
      <div class="flex max-h-64 immich-scrollbar flex-col gap-3 overflow-y-auto">
        <div class="flex items-center justify-between gap-2" data-testid="all-photos-filter-album-row">
          <Label id="all-photos-filter-not-in-album-label" for="all-photos-filter-not-in-album">
            {$t('not_in_any_album')}
          </Label>
          <Checkbox
            id="all-photos-filter-not-in-album"
            aria-labelledby="all-photos-filter-not-in-album-label"
            bind:checked={notInAlbum}
          />
        </div>
        {#if query.isPending}
          <!-- eslint-disable-next-line svelte/require-each-key -->
          {#each { length: 3 } as _}
            <div class="flex animate-pulse items-center justify-between gap-2">
              <span class="h-4 w-36 bg-slate-200"></span>
              <span class="size-4 rounded-sm bg-slate-200"></span>
            </div>
          {/each}
        {:else}
          {#each albums as album (album.id)}
            {const id = `all-photos-filter-album-${album.id}`}
            <div class="flex items-center justify-between gap-2" data-testid="all-photos-filter-album-row">
              <Label id="{id}-label" for={id}>
                {album.albumName}
                {#if isSharedWithMe(album)}
                  <Icon
                    icon={mdiShareVariantOutline}
                    size="16"
                    class="ms-1 inline opacity-70"
                    title={$t('shared')}
                    aria-label={$t('shared')}
                  />
                {/if}
              </Label>
              <Checkbox
                {id}
                aria-labelledby="{id}-label"
                bind:checked={() => albumIds.includes(album.id), (checked) => toggleAlbum(album.id, checked)}
              />
            </div>
          {/each}
        {/if}
      </div>
    </Stack>

    <div class="flex justify-end">
      <Button size="small" variant="outline" color="secondary" shape="round" onclick={onReset}>{$t('reset')}</Button>
    </div>
  </Stack>
</FormModal>
