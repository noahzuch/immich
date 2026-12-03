import { BadRequestException } from '@nestjs/common';
import { Kysely } from 'kysely';
import { randomBytes } from 'node:crypto';
import { AssetOrderBy, AssetVisibility, SharedLinkType } from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { PartnerRepository } from 'src/repositories/partner.repository.js';
import { SharedLinkRepository } from 'src/repositories/shared-link.repository.js';
import { DB } from 'src/schema/index.js';
import { TimelineService } from 'src/services/timeline.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const timeBucket = '1970-02-01';

// eslint-disable-next-line unicorn/no-unnecessary-parameters
const setup = (db?: Kysely<DB>) => {
  return newMediumService(TimelineService, {
    database: db || defaultDatabase,
    real: [AssetRepository, AccessRepository, PartnerRepository],
    mock: [LoggingRepository],
  });
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(TimelineService.name, () => {
  describe('getTimeBuckets', () => {
    it('should get time buckets by month', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const dates = [new Date('1970-01-01'), new Date('1970-02-10'), new Date('1970-02-11'), new Date('1970-02-11')];
      for (const localDateTime of dates) {
        const { asset } = await ctx.newAsset({ ownerId: user.id, localDateTime });
        await ctx.newExif({ assetId: asset.id, make: 'Canon' });
      }

      const response = sut.getTimeBuckets(auth, {});
      await expect(response).resolves.toEqual([
        { count: 3, timeBucket: '1970-02-01' },
        { count: 1, timeBucket: '1970-01-01' },
      ]);
    });

    it.each([
      { hasCoordinates: true, count: 1 },
      { hasCoordinates: false, count: 2 },
    ])('should filter time buckets by hasCoordinates=$hasCoordinates', async ({ hasCoordinates, count }) => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      for (const coordinates of [{ latitude: 10, longitude: 20 }, { latitude: 10 }, {}]) {
        const { asset } = await ctx.newAsset({ ownerId: user.id, localDateTime: new Date('1970-01-01') });
        await ctx.newExif({ assetId: asset.id, make: 'Canon', ...coordinates });
      }

      const response = sut.getTimeBuckets(auth, { hasCoordinates });
      await expect(response).resolves.toEqual([{ count, timeBucket: '1970-01-01' }]);
    });

    it('should return error if time bucket is requested with partners asset and archived', async () => {
      const { sut } = setup();
      const auth = factory.auth();
      const response1 = sut.getTimeBuckets(auth, { withPartners: true, visibility: AssetVisibility.Archive });
      await expect(response1).rejects.toBeInstanceOf(BadRequestException);
      await expect(response1).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );

      const response2 = sut.getTimeBuckets(auth, { withPartners: true, visibility: AssetVisibility.Hidden });
      await expect(response2).rejects.toBeInstanceOf(BadRequestException);
      await expect(response2).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );
    });

    it('should default to timeline visibility if time bucket is requested with partners assets', async () => {
      const { sut } = setup();
      const auth = factory.auth();
      await expect(sut.getTimeBuckets(auth, { withPartners: true })).resolves.toEqual([]);
    });

    it('should return error if time bucket is requested with partners asset and favorite', async () => {
      const { sut } = setup();
      const auth = factory.auth();
      const response1 = sut.getTimeBuckets(auth, { withPartners: true, isFavorite: false });
      await expect(response1).rejects.toBeInstanceOf(BadRequestException);
      await expect(response1).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );

      const response2 = sut.getTimeBuckets(auth, { withPartners: true, isFavorite: true });
      await expect(response2).rejects.toBeInstanceOf(BadRequestException);
      await expect(response2).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );
    });

    it('should return error if time bucket is requested with partners asset and trash', async () => {
      const { sut } = setup();
      const auth = factory.auth();
      const response = sut.getTimeBuckets(auth, { withPartners: true, isTrashed: true });
      await expect(response).rejects.toBeInstanceOf(BadRequestException);
      await expect(response).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );
    });

    it('should return error if time bucket is requested with locked visibility for partner', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { user: partner } = await ctx.newUser();
      await ctx.newPartner({ sharedById: partner.id, sharedWithId: user.id });

      const auth = factory.auth({ user, session: { hasElevatedPermission: true } });

      const response = sut.getTimeBuckets(auth, { userId: partner.id, visibility: AssetVisibility.Locked });
      await expect(response).rejects.toThrow(
        'Only non-archived, non-trashed, non-favorited, non-locked assets can be requested for other users',
      );
    });

    it('should not allow access for unrelated shared links', async () => {
      const { sut } = setup();
      const auth = factory.auth({ sharedLink: {} });
      const response = sut.getTimeBuckets(auth, {});
      await expect(response).rejects.toBeInstanceOf(BadRequestException);
      await expect(response).rejects.toThrow('Not found or no timeline.read access');
    });
  });

  describe('getTimeBucket', () => {
    it.each([
      { hasCoordinates: true, expected: ['both'] },
      { hasCoordinates: false, expected: ['latitude', 'none'] },
    ])('should filter time bucket by hasCoordinates=$hasCoordinates', async ({ hasCoordinates, expected }) => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const assets = {
        both: { latitude: 10, longitude: 20 },
        latitude: { latitude: 10 },
        none: {},
      };
      const ids: Record<string, string> = {};
      for (const [name, coordinates] of Object.entries(assets)) {
        const { asset } = await ctx.newAsset({ ownerId: user.id, localDateTime: new Date('1970-01-01') });
        await ctx.newExif({ assetId: asset.id, make: 'Canon', ...coordinates });
        ids[name] = asset.id;
      }

      const response = JSON.parse(await sut.getTimeBucket(auth, { timeBucket: '1970-01-01', hasCoordinates }));
      expect(response.id.toSorted()).toEqual(expected.map((name) => ids[name]).toSorted());
    });

    it('should return time bucket', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { asset } = await ctx.newAsset({
        ownerId: user.id,
        localDateTime: new Date('1970-02-12'),
        deletedAt: new Date(),
      });
      await ctx.newExif({ assetId: asset.id, make: 'Canon' });
      const auth = factory.auth({ user: { id: user.id } });
      const rawResponse = await sut.getTimeBucket(auth, { timeBucket: '1970-02-01', isTrashed: true });
      const response = JSON.parse(rawResponse);
      expect(response).toEqual(expect.objectContaining({ isTrashed: [true] }));
    });

    it('should handle a bucket without any assets', async () => {
      const { sut } = setup();
      const rawResponse = await sut.getTimeBucket(factory.auth(), { timeBucket: '1970-02-01' });
      const response = JSON.parse(rawResponse);
      expect(response).toEqual({
        city: [],
        country: [],
        createdAt: [],
        duration: [],
        id: [],
        visibility: [],
        isFavorite: [],
        isImage: [],
        isTrashed: [],
        livePhotoVideoId: [],
        fileCreatedAt: [],
        localOffsetHours: [],
        ownerId: [],
        projectionType: [],
        ratio: [],
        status: [],
        thumbhash: [],
      });
    });

    it('should handle 5 digit years', async () => {
      const { sut } = setup();
      const rawResponse = await sut.getTimeBucket(factory.auth(), { timeBucket: '012345-01-01' });
      const response = JSON.parse(rawResponse);
      expect(response).toEqual(expect.objectContaining({ id: [] }));

      const createdAtResponse = await sut.getTimeBucket(factory.auth(), {
        timeBucket: '012345-01-01',
        orderBy: AssetOrderBy.CreatedAt,
      });
      expect(JSON.parse(createdAtResponse)).toEqual(expect.objectContaining({ id: [] }));
    });

    it('should bucket by upload month when ordering by createdAt', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user: { id: user.id } });
      const dates = [
        '1970-01-31T23:59:59.999Z',
        '1970-02-01T00:00:00.000Z',
        '1970-02-28T23:59:59.999Z',
        '1970-03-01T00:00:00.000Z',
      ];
      const ids: string[] = [];
      for (const createdAt of dates) {
        const { asset } = await ctx.newAsset({ ownerId: user.id, createdAt, localDateTime: new Date('2000-01-01') });
        await ctx.newExif({ assetId: asset.id, make: 'Canon' });
        ids.push(asset.id);
      }

      const rawResponse = await sut.getTimeBucket(auth, { timeBucket: '1970-02-01', orderBy: AssetOrderBy.CreatedAt });
      const response = JSON.parse(rawResponse);
      expect(response.id).toEqual([ids[2], ids[1]]);
    });

    it('should return time bucket in trash', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { asset } = await ctx.newAsset({
        ownerId: user.id,
        localDateTime: new Date('1970-02-12'),
        deletedAt: new Date(),
      });
      await ctx.newExif({ assetId: asset.id, make: 'Canon' });
      const auth = factory.auth({ user: { id: user.id } });
      const rawResponse = await sut.getTimeBucket(auth, { timeBucket: '1970-02-01', isTrashed: true });
      const response = JSON.parse(rawResponse);
      expect(response).toEqual(expect.objectContaining({ isTrashed: [true] }));
    });

    it('should return false for favorite status unless asset owner', async () => {
      const { sut, ctx } = setup();
      const [{ asset: asset1 }, { asset: asset2 }] = await Promise.all([
        ctx.newUser().then(async ({ user }) => {
          const result = await ctx.newAsset({
            ownerId: user.id,
            fileCreatedAt: new Date('1970-02-12'),
            localDateTime: new Date('1970-02-12'),
            isFavorite: true,
          });
          await ctx.newExif({ assetId: result.asset.id, make: 'Canon' });
          return result;
        }),

        ctx.newUser().then(async ({ user }) => {
          const result = await ctx.newAsset({
            ownerId: user.id,
            fileCreatedAt: new Date('1970-02-13'),
            localDateTime: new Date('1970-02-13'),
            isFavorite: true,
          });
          await ctx.newExif({ assetId: result.asset.id, make: 'Canon' });
          return result;
        }),
      ]);

      await Promise.all([
        ctx.newPartner({ sharedById: asset1.ownerId, sharedWithId: asset2.ownerId }),
        ctx.newPartner({ sharedById: asset2.ownerId, sharedWithId: asset1.ownerId }),
      ]);

      const auth1 = factory.auth({ user: { id: asset1.ownerId } });
      const rawResponse1 = await sut.getTimeBucket(auth1, {
        timeBucket: '1970-02-01',
        withPartners: true,
        visibility: AssetVisibility.Timeline,
      });
      const response1 = JSON.parse(rawResponse1);
      expect(response1).toEqual(expect.objectContaining({ id: [asset2.id, asset1.id], isFavorite: [false, true] }));

      const auth2 = factory.auth({ user: { id: asset2.ownerId } });
      const rawResponse2 = await sut.getTimeBucket(auth2, {
        timeBucket: '1970-02-01',
        withPartners: true,
        visibility: AssetVisibility.Timeline,
      });
      const response2 = JSON.parse(rawResponse2);
      expect(response2).toEqual(expect.objectContaining({ id: [asset2.id, asset1.id], isFavorite: [true, false] }));
    });
  });

  it('should strip geodata metadata if shared link without exif', async () => {
    const { sut, ctx } = setup();
    const sharedLinkRepo = ctx.get(SharedLinkRepository);

    const { user } = await ctx.newUser();
    const { asset } = await ctx.newAsset({
      ownerId: user.id,
      localDateTime: new Date('1970-02-12'),
      deletedAt: new Date(),
    });
    const { album } = await ctx.newAlbum({ ownerId: user.id });
    await ctx.newAlbumAsset({ albumId: album.id, assetId: asset.id });

    const { id: sharedLinkId } = await sharedLinkRepo.create({
      allowUpload: false,
      key: Buffer.from('123'),
      type: SharedLinkType.Album,
      userId: user.id,
      albumId: album.id,
    });

    await ctx.newExif({ assetId: asset.id, city: 'Austin', country: 'USA' });
    const auth = factory.auth({ sharedLink: { id: sharedLinkId, showExif: false } });
    const rawResponse = await sut.getTimeBucket(auth, { albumId: album.id, timeBucket: '1970-02-01', isTrashed: true });
    const response = JSON.parse(rawResponse);
    expect(response).not.toEqual(expect.objectContaining({ city: expect.any(Array), country: expect.any(Array) }));
  });

  it('should ignore hasCoordinates if shared link without exif', async () => {
    const { sut, ctx } = setup();
    const sharedLinkRepo = ctx.get(SharedLinkRepository);
    const { user } = await ctx.newUser();
    const { album } = await ctx.newAlbum({ ownerId: user.id });
    for (const coordinates of [{ latitude: 10, longitude: 20 }, {}]) {
      const { asset } = await ctx.newAsset({ ownerId: user.id, localDateTime: new Date('1970-01-01') });
      await ctx.newExif({ assetId: asset.id, make: 'Canon', ...coordinates });
      await ctx.newAlbumAsset({ albumId: album.id, assetId: asset.id });
    }
    const { id: sharedLinkId } = await sharedLinkRepo.create({
      allowUpload: false,
      key: Buffer.from('456'),
      type: SharedLinkType.Album,
      userId: user.id,
      albumId: album.id,
    });
    const auth = factory.auth({ sharedLink: { id: sharedLinkId, showExif: false } });

    const response = sut.getTimeBuckets(auth, { albumId: album.id, hasCoordinates: true });
    await expect(response).resolves.toEqual([{ count: 2, timeBucket: '1970-01-01' }]);
  });

  // fork(all-photos): albumIds / isNotInAlbum / withSharedAlbums
  describe('all photos filters', () => {
    it('should return assets in any of the albumIds (OR) from buckets and bucket', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const [a1, a2, a3] = [
        await seedAsset(ctx, user.id),
        await seedAsset(ctx, user.id),
        await seedAsset(ctx, user.id),
      ];
      const { album: albumA } = await ctx.newAlbum({ ownerId: user.id }, [a1]);
      const { album: albumB } = await ctx.newAlbum({ ownerId: user.id }, [a2]);
      expect(a3).toBeDefined();

      const albumIds = [albumA.id, albumB.id];
      await expect(bucketIds(sut, auth, { albumIds })).resolves.toEqual([a1, a2].toSorted());
      await expect(sut.getTimeBuckets(auth, { albumIds })).resolves.toEqual([{ count: 2, timeBucket }]);
    });

    it('should narrow shared album assets to the owner scope unless withSharedAlbums is set', async () => {
      const { sut, ctx } = setup();
      const { user: me } = await ctx.newUser();
      const { user: other } = await ctx.newUser();
      const auth = factory.auth({ user: me });
      const a1 = await seedAsset(ctx, me.id);
      const o1 = await seedAsset(ctx, other.id);
      const { album } = await ctx.newAlbum({ ownerId: other.id }, [a1, o1]);
      await ctx.newAlbumUser({ albumId: album.id, userId: me.id });

      await expect(bucketIds(sut, auth, { albumIds: [album.id] })).resolves.toEqual([a1]);
      await expect(
        bucketIds(sut, auth, { albumIds: [album.id], withSharedAlbums: true, withPartners: true }),
      ).resolves.toEqual([a1, o1].toSorted());
    });

    describe('isNotInAlbum', () => {
      it('should return only assets in no album visible to the user', async () => {
        const { sut, auth, ids } = await seedNotInAlbum();
        await expect(bucketIds(sut, auth, { isNotInAlbum: true })).resolves.toEqual(
          [ids.n3, ids.n4, ids.n5].toSorted(),
        );
      });

      it('should return the union with albumIds', async () => {
        const { sut, auth, mine, ids } = await seedNotInAlbum();
        await expect(bucketIds(sut, auth, { albumIds: [mine.id], isNotInAlbum: true })).resolves.toEqual(
          [ids.n1, ids.n3, ids.n4, ids.n5].toSorted(),
        );
      });
    });

    describe('withSharedAlbums', () => {
      it('should include only visible assets of albums shared with the user', async () => {
        const { sut, auth, s1 } = await seedShared();
        await expect(bucketIds(sut, auth, { withSharedAlbums: true, withPartners: true })).resolves.toEqual([s1]);
      });

      it('should not include shared album assets without withSharedAlbums', async () => {
        const { sut, auth } = await seedShared();
        await expect(bucketIds(sut, auth, { withPartners: true })).resolves.toEqual([]);
      });
    });

    describe('withAlbumIds', () => {
      it('should return the visible album ids per asset', async () => {
        const { sut, auth, m1, m2, a, s } = await seedAlbumIds();
        const parsed = JSON.parse(await sut.getTimeBucket(auth, { timeBucket, withAlbumIds: true }));
        expect(parsed.albumIds[parsed.id.indexOf(m1)].toSorted()).toEqual([a.id, s.id].toSorted());
        expect(parsed.albumIds[parsed.id.indexOf(m2)]).toEqual([]);
      });

      it('should not return albumIds for shared link auth even if requested', async () => {
        const { sut, ctx } = setup();
        const { user } = await ctx.newUser();
        const m1 = await seedAsset(ctx, user.id);
        const { album } = await ctx.newAlbum({ ownerId: user.id }, [m1]);
        const { id: sharedLinkId } = await ctx.get(SharedLinkRepository).create({
          allowUpload: false,
          key: randomBytes(16),
          type: SharedLinkType.Album,
          userId: user.id,
          albumId: album.id,
        });
        const auth = factory.auth({ user, sharedLink: { id: sharedLinkId, showExif: true } });
        const parsed = JSON.parse(
          await sut.getTimeBucket(auth, {
            timeBucket,
            albumId: album.id,
            withAlbumIds: true,
            withSharedAlbums: true,
            isNotInAlbum: true,
          }),
        );
        expect(parsed.id).toEqual([m1]);
        expect(Object.keys(parsed)).not.toContain('albumIds');
      });

      it('should not return albumIds unless requested', async () => {
        const { sut, auth } = await seedAlbumIds();
        const parsed = JSON.parse(await sut.getTimeBucket(auth, { timeBucket }));
        expect(Object.keys(parsed)).not.toContain('albumIds');
      });
    });
  });
});

// fork(all-photos): helpers for the 'all photos filters' tests
const seedAsset = async (
  ctx: ReturnType<typeof setup>['ctx'],
  ownerId: string,
  visibility: AssetVisibility = AssetVisibility.Timeline,
) => {
  const { asset } = await ctx.newAsset({ ownerId, localDateTime: new Date('1970-02-10'), visibility });
  await ctx.newExif({ assetId: asset.id, make: 'Canon' });
  return asset.id;
};

const seedAlbumIds = async () => {
  const { sut, ctx } = setup();
  const { user: me } = await ctx.newUser();
  const { user: other } = await ctx.newUser();
  const auth = factory.auth({ user: me });
  const m1 = await seedAsset(ctx, me.id);
  const m2 = await seedAsset(ctx, me.id);
  const { album: a } = await ctx.newAlbum({ ownerId: me.id }, [m1]);
  const { album: s } = await ctx.newAlbum({ ownerId: other.id }, [m1]);
  await ctx.newAlbumUser({ albumId: s.id, userId: me.id });
  await ctx.newAlbum({ ownerId: other.id }, [m1]);
  await ctx.newAlbum({ ownerId: me.id, deletedAt: new Date() }, [m1]);
  return { sut, auth, m1, m2, a, s };
};

const seedNotInAlbum = async () => {
  const { sut, ctx } = setup();
  const { user: me } = await ctx.newUser();
  const { user: other } = await ctx.newUser();
  const auth = factory.auth({ user: me });
  const [n1, n2, n3, n4, n5] = [
    await seedAsset(ctx, me.id),
    await seedAsset(ctx, me.id),
    await seedAsset(ctx, me.id),
    await seedAsset(ctx, me.id),
    await seedAsset(ctx, me.id),
  ];
  const { album: mine } = await ctx.newAlbum({ ownerId: me.id }, [n1]);
  const { album: shared } = await ctx.newAlbum({ ownerId: other.id }, [n2]);
  await ctx.newAlbumUser({ albumId: shared.id, userId: me.id });
  await ctx.newAlbum({ ownerId: me.id, deletedAt: new Date() }, [n3]);
  const { album: foreign } = await ctx.newAlbum({ ownerId: other.id });
  await ctx.newAlbumAsset({ albumId: foreign.id, assetId: n4 });
  return { sut, auth, mine, ids: { n1, n2, n3, n4, n5 } };
};

const seedShared = async () => {
  const { sut, ctx } = setup();
  const { user: me } = await ctx.newUser();
  const { user: other } = await ctx.newUser();
  const auth = factory.auth({ user: me });
  const s1 = await seedAsset(ctx, other.id);
  const s2 = await seedAsset(ctx, other.id);
  const s3 = await seedAsset(ctx, other.id);
  const s4 = await seedAsset(ctx, other.id);
  const s5 = await seedAsset(ctx, other.id, AssetVisibility.Archive);
  const s6 = await seedAsset(ctx, other.id, AssetVisibility.Hidden);
  const s7 = await seedAsset(ctx, other.id, AssetVisibility.Locked);

  const { album: shared } = await ctx.newAlbum({ ownerId: other.id }, [s1, s5, s6, s7]);
  await ctx.newAlbumUser({ albumId: shared.id, userId: me.id });
  await ctx.newAlbum({ ownerId: other.id }, [s2]);
  const { album: deleted } = await ctx.newAlbum({ ownerId: other.id, deletedAt: new Date() }, [s3]);
  await ctx.newAlbumUser({ albumId: deleted.id, userId: me.id });
  const { album: linked } = await ctx.newAlbum({ ownerId: other.id }, [s4]);
  await ctx.get(SharedLinkRepository).create({
    allowUpload: false,
    key: randomBytes(16),
    type: SharedLinkType.Album,
    userId: other.id,
    albumId: linked.id,
  });
  return { sut, auth, s1 };
};

const bucketIds = async (
  sut: ReturnType<typeof setup>['sut'],
  auth: ReturnType<typeof factory.auth>,
  dto: Parameters<TimelineService['getTimeBucket']>[1] extends infer T ? Omit<NonNullable<T>, 'timeBucket'> : never,
) => {
  const raw = await sut.getTimeBucket(auth, { timeBucket, ...dto });
  return (JSON.parse(raw).id as string[]).toSorted();
};
