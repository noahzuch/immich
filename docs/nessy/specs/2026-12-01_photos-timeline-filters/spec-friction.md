# Spec friction — "All photos"

Places where `spec.html` / `decisions.md` and the code disagree or cannot be implemented as written, and how each was resolved.
Format: `- [Task N] <friction> → <resolution>`.

- [Plan] Spec speaks of albums "owned by or shared with the user" as if ownership were a column; in the code the owner is an `album_user` row with `role = 'owner'` (no `album.ownerId`). `inSharedAlbum(userId, 'asset.id')` therefore already means "in any non-deleted album the user can see" (owned or shared) → used it for `withSharedAlbums`, `isNotInAlbum` (negated) and `withAlbumIds`.
- [Plan] Spec says the server "reuses the any-album predicate in `server/src/utils/database.ts`", but `albumIdsPredicates` is module-private and `database.ts` is not in the AC-36 allow-list → the OR predicate is written as a small private helper in `asset.repository.ts` instead of exporting it.
- [Plan] Spec ties the upstream key `include_shared_albums` (D-48) to a new key; the name `include_shared_albums` is already taken upstream → new keys are prefixed `all_photos_include_shared_albums[_description]`.
- [Plan] Explore page shows `no_explore_results_message` when People/Places/Recently added are all empty; the always-visible All-photos section (D-45) will appear together with that placeholder. Left as is (upstream file edits are limited to 2 lines).
