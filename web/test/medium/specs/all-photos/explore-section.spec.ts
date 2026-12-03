import { Route } from '#lib/route.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';

// fork(all-photos): Explore entry section (spec AC-1..AC-4)
const seedMonths = (data: MockData) => {
  const assets = [
    ...Array.from({ length: 8 }, (_, index) =>
      factory.asset({ fileCreatedAt: `2024-02-${String(index + 1).padStart(2, '0')}T12:00:00.000Z` }),
    ),
    ...Array.from({ length: 8 }, (_, index) =>
      factory.asset({ fileCreatedAt: `2024-01-${String(index + 1).padStart(2, '0')}T12:00:00.000Z` }),
    ),
  ];
  data.addAssets(assets);
};

test.describe('explore all photos section', () => {
  test('is the first section, preloaded with 12 thumbnails from 2 bucket calls', async ({ page, data, api }) => {
    seedMonths(data);
    data.addPeople(factory.person());
    await page.goto(Route.explore());

    const heading = page.getByText('all_photos', { exact: true });
    await expect(heading).toBeVisible();
    expect(api.getTimeBucket.calls).toHaveLength(2);
    const peopleHeading = page.getByText('people', { exact: true });
    await expect(peopleHeading).toBeVisible();
    const headingBox = (await heading.boundingBox())!;
    const peopleBox = (await peopleHeading.boundingBox())!;
    expect(headingBox.y).toBeLessThan(peopleBox.y);
    await expect(page.getByTestId('all-photos-explore-thumbnail')).toHaveCount(12);
  });

  test('thumbnail and view_all lead to /all-photos without opening the viewer', async ({ page, data, app }) => {
    seedMonths(data);
    await page.goto(Route.explore());
    await page.getByTestId('all-photos-explore-thumbnail').first().click();
    await expect(page).toHaveURL(Route.allPhotos());
    await expect(app.viewer.root).toHaveCount(0);

    await page.goto(Route.explore());
    await page.getByRole('link', { name: 'view_all', exact: true }).first().click();
    await expect(page).toHaveURL(Route.allPhotos());
  });

  test('shows heading and view_all without thumbnails when there are no assets', async ({ page }) => {
    await page.goto(Route.explore());
    await expect(page.getByText('all_photos', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'view_all', exact: true })).toBeVisible();
    await expect(page.getByTestId('all-photos-explore-thumbnail')).toHaveCount(0);
  });

  test('keeps the page usable when loading the preview fails', async ({ page, data, api, logger }) => {
    seedMonths(data);
    data.addPeople(factory.person());
    api.on({ getTimeBuckets: () => ({ status: 500, json: { message: 'boom', statusCode: 500 } }) });
    await page.goto(Route.explore());

    await expect(page.getByText('people', { exact: true })).toBeVisible();
    await expect(page.getByText('all_photos', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'view_all', exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('all-photos-explore-thumbnail')).toHaveCount(0);
    expect(logger.error).toHaveBeenCalledWith(/500/);
  });
});
