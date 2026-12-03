<script lang="ts">
  // fork(all-photos): page composition after routes/(user)/photos/[[assetId=id]]/+page.svelte
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AlbumLabels from '#lib/components/all-photos/AlbumLabels.svelte';
  import AllPhotosFilterModal from '#lib/components/all-photos/AllPhotosFilterModal.svelte';
  import {
    isFilterActive,
    matchesAlbumFilter,
    parseAllPhotosState,
    toAllPhotosUrl,
    toTimelineOptions,
    withValidAlbums,
    type AllPhotosState,
  } from '#lib/components/all-photos/all-photos-state.ts';
  import { collectOwnerIds, getOwnerUserQuery } from '#lib/components/all-photos/owner-users.ts';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import EmptyPlaceholder from '#lib/components/shared-components/EmptyPlaceholder.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import MenuOption from '#lib/components/shared-components/context-menu/MenuOption.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import ChangeDate from '#lib/components/timeline/actions/ChangeDateAction.svelte';
  import ChangeDescription from '#lib/components/timeline/actions/ChangeDescriptionAction.svelte';
  import ChangeLocation from '#lib/components/timeline/actions/ChangeLocationAction.svelte';
  import DeleteAssets from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import FavoriteAction from '#lib/components/timeline/actions/FavoriteAction.svelte';
  import LinkLivePhotoAction from '#lib/components/timeline/actions/LinkLivePhotoAction.svelte';
  import SelectAllAssets from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import { AssetAction } from '#lib/constants.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { getStackBulkActions } from '#lib/services/stack.service.ts';
  import { type OnLink, type OnUnlink } from '#lib/utils/actions.ts';
  import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { ActionButton, Button, CommandPaletteDefaultProvider, IconButton, modalManager } from '@immich/ui';
  import {
    mdiAccountEye,
    mdiAccountEyeOutline,
    mdiDotsVertical,
    mdiEyeOutline,
    mdiTag,
    mdiTagOutline,
    mdiTune,
  } from '@mdi/js';
  import { createQueries, createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type { PageData } from './$types';

  type Props = {
    data: PageData;
  };

  let { data }: Props = $props();

  let timelineManager = $state<TimelineManager>() as TimelineManager;

  // $app/state exposes a read-only URL; the fork helpers take plain URL / URLSearchParams.
  const urlState = $derived(parseAllPhotosState(new URLSearchParams(page.url.search)));

  const albumsQuery = createQuery(getAllAlbumsQuery, () => queryClient);
  const albumsById = $derived(new Map((albumsQuery.data ?? []).map((album) => [album.id, album])));
  // Album ids are only trusted once the album list has loaded; if it failed, none are (spec §10).
  const knownAlbumIds = $derived.by(() => {
    if (albumsQuery.isSuccess) {
      return new Set(albumsById.keys());
    }
    return albumsQuery.isError ? new Set<string>() : undefined;
  });
  const validState = $derived(knownAlbumIds ? withValidAlbums(urlState, knownAlbumIds) : urlState);
  const options = $derived(toTimelineOptions(validState));

  // One cached query per distinct owner of the loaded assets, never per thumbnail.
  const ownerIds = $derived(collectOwnerIds(timelineManager?.months ?? [], authManager.user.id));
  const ownerQueries = createQueries(
    () => ({ queries: ownerIds.map((id) => getOwnerUserQuery(id)) }),
    () => queryClient,
  );
  // Owner names are drawn by the fork overlay (pill + icon) in both label modes, so upstream's badge gets no users;
  // without labels the overlay gets no albums and shows only the owner.
  const noAlbums: ReadonlyMap<string, AlbumResponseDto> = new Map();
  const albumUsers = $derived(
    validState.showOwners ? ownerQueries.map((query) => query.data).filter((user) => user !== undefined) : [],
  );

  // No websocket live updates on this page (spec §10, edge case 7): drop the connection after each (re-)init.
  $effect(() => {
    if (timelineManager?.isInitialized) {
      timelineManager.disconnect();
    }
  });

  const updateAlbumIds = (assetIds: string[], change: (albumIds: string[]) => string[]) => {
    const mismatched: string[] = [];
    timelineManager.update(assetIds, (asset) => {
      if (!asset.albumIds) {
        return;
      }
      asset.albumIds = change(asset.albumIds);
      if (!matchesAlbumFilter(validState, asset.albumIds)) {
        mismatched.push(asset.id);
      }
    });
    if (mismatched.length > 0) {
      timelineManager.removeAssets(mismatched);
    }
  };

  const onAlbumAddAssets = ({ assetIds, albumIds }: { assetIds: string[]; albumIds: string[] }) => {
    const added = albumIds.filter((id) => albumsById.has(id));
    if (added.length > 0) {
      updateAlbumIds(assetIds, (current) => [...current, ...added.filter((id) => !current.includes(id))]);
    }
  };

  const onAlbumRemoveAssets = ({ assetIds, albumIds }: { assetIds: string[]; albumIds: string[] }) =>
    updateAlbumIds(assetIds, (current) => current.filter((id) => !albumIds.includes(id)));

  const navigate = (next: AllPhotosState) => goto(toAllPhotosUrl(new URL(page.url.href), next), { reset: false });

  const handleFilter = async () => {
    const result = await modalManager.show(AllPhotosFilterModal, { state: validState });
    if (result) {
      await navigate(result);
    }
  };

  const resetFilter = () => navigate({ ...validState, includeShared: true, albumIds: [], notInAlbum: false });

  // Selection handlers copied from routes/(user)/photos/[[assetId=id]]/+page.svelte
  let selectedAssets = $derived(assetMultiSelectManager.assets);
  let isLinkActionAvailable = $derived.by(() => {
    const isLivePhoto = selectedAssets.length === 1 && !!selectedAssets[0].livePhotoVideoId;
    const isLivePhotoCandidate =
      selectedAssets.length === 2 &&
      selectedAssets.some((asset) => asset.isImage) &&
      selectedAssets.some((asset) => asset.isVideo);

    return assetMultiSelectManager.isAllUserOwned && (isLivePhoto || isLivePhotoCandidate);
  });

  const handleEscape = () => {
    if (assetViewerManager.isViewing) {
      return;
    }
    if (assetMultiSelectManager.selectionActive) {
      assetMultiSelectManager.clear();
      return;
    }
  };

  const handleLink: OnLink = ({ still, motion }) => {
    timelineManager.removeAssets([motion.id]);
    timelineManager.upsertAssets([still]);
  };

  const handleUnlink: OnUnlink = ({ still, motion }) => {
    timelineManager.upsertAssets([motion]);
    timelineManager.upsertAssets([still]);
  };

  const handleSetVisibility = (assetIds: string[]) => {
    timelineManager.removeAssets(assetIds);
    assetMultiSelectManager.clear();
  };
</script>

<OnEvents {onAlbumAddAssets} {onAlbumRemoveAssets} />

<UserPageLayout title={data.meta.title} hideNavbar={assetMultiSelectManager.selectionActive} scrollbar={false}>
  {#snippet buttons()}
    <div class="flex items-center gap-1">
      <IconButton
        shape="round"
        color="secondary"
        variant="ghost"
        icon={mdiTune}
        aria-label={$t('filters')}
        indicator={isFilterActive(validState) ? 'primary' : undefined}
        onclick={handleFilter}
      />
      <ButtonContextMenu icon={mdiEyeOutline} title={$t('display_options')} color="secondary">
        <MenuOption
          icon={validState.showOwners ? mdiAccountEye : mdiAccountEyeOutline}
          text={validState.showOwners ? $t('hide_asset_owners') : $t('view_asset_owners')}
          onClick={() => navigate({ ...validState, showOwners: !validState.showOwners })}
        />
        <MenuOption
          icon={validState.showLabels ? mdiTag : mdiTagOutline}
          text={validState.showLabels ? $t('hide_album_labels') : $t('show_album_labels')}
          onClick={() => navigate({ ...validState, showLabels: !validState.showLabels })}
        />
      </ButtonContextMenu>
    </div>
  {/snippet}

  <Timeline
    enableRouting={true}
    bind:timelineManager
    {options}
    albumUsers={[]}
    assetInteraction={assetMultiSelectManager}
    removeAction={AssetAction.ARCHIVE}
    onEscape={handleEscape}
    withStacked
    customThumbnailLayout={labels}
  >
    {#snippet empty()}
      {#if isFilterActive(validState)}
        <div class="mx-auto mt-10 flex w-1/2 flex-col items-center gap-4">
          <EmptyPlaceholder text={$t('no_photos_match_filter')} fullWidth />
          <Button size="small" shape="round" onclick={resetFilter}>{$t('reset_filter')}</Button>
        </div>
      {:else}
        <EmptyPlaceholder text={$t('no_assets_message')} onClick={() => openFileUploadDialog()} class="mx-auto mt-10" />
      {/if}
    {/snippet}
  </Timeline>
</UserPageLayout>

{#snippet labels(asset: Parameters<typeof AlbumLabels>[1]['asset'])}
  <AlbumLabels
    {asset}
    albumsById={validState.showLabels ? albumsById : noAlbums}
    owner={albumUsers.find((user) => user.id === asset.ownerId)}
    selected={assetMultiSelectManager.hasSelectedAsset(asset.id)}
  />
{/snippet}

<!-- Selection bar copied from routes/(user)/photos/[[assetId=id]]/+page.svelte -->
{#if assetMultiSelectManager.selectionActive}
  <AssetSelectControlBar>
    {const Actions = $derived(getAssetBulkActions($t))}
    {const StackActions = $derived(getStackBulkActions($t))}
    <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />

    <ActionButton action={Actions.CreateSharedLink} />
    <SelectAllAssets {timelineManager} assetInteraction={assetMultiSelectManager} />
    <ActionButton action={Actions.AddToAlbum} />

    {#if assetMultiSelectManager.isAllUserOwned}
      <FavoriteAction
        removeFavorite={assetMultiSelectManager.isAllFavorite}
        onFavorite={(ids, isFavorite) => timelineManager.update(ids, (asset) => (asset.isFavorite = isFavorite))}
      />

      <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')}>
        <DownloadAction menuItem />
        <ActionMenuItem action={StackActions.Stack} />
        <ActionMenuItem action={StackActions.Unstack} />
        {#if isLinkActionAvailable}
          <LinkLivePhotoAction
            menuItem
            unlink={assetMultiSelectManager.assets.length === 1}
            onLink={handleLink}
            onUnlink={handleUnlink}
          />
        {/if}
        <ChangeDate menuItem />
        <ChangeDescription menuItem />
        <ChangeLocation menuItem />
        <ActionMenuItem action={Actions.Archive} />
        <ActionMenuItem action={Actions.Unarchive} />
        <ActionMenuItem action={Actions.Tag} />
        <DeleteAssets
          menuItem
          onAssetDelete={(assetIds) => timelineManager.removeAssets(assetIds)}
          onUndoDelete={(assets) => timelineManager.upsertAssets(assets)}
        />
        <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
        <hr />
        <ActionMenuItem action={Actions.RegenerateThumbnailJob} />
        <ActionMenuItem action={Actions.RefreshMetadataJob} />
        <ActionMenuItem action={Actions.TranscodeVideoJob} />
      </ButtonContextMenu>
    {:else}
      <DownloadAction />
    {/if}
  </AssetSelectControlBar>
{/if}
