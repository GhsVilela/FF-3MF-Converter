import { expect, test, type APIRequestContext } from '@playwright/test';
import path from 'node:path';

const fixture = path.resolve('tests/fixtures/four-color.3mf');
const multiPlateFixture = path.resolve('tests/fixtures/multi-plate-preview.3mf');

async function clearProfiles(request: APIRequestContext): Promise<void> {
  const response = await request.get('/api/gcode-profiles/ad5x/0.4');
  if (!response.ok()) return;
  const body = (await response.json()) as {
    profiles?: Array<{ id: string }>;
  };
  for (const profile of body.profiles ?? []) {
    await request.delete(`/api/gcode-profiles/ad5x/0.4/${profile.id}`);
  }
}

test.beforeEach(async ({ request }) => {
  await clearProfiles(request);
});

test('converts a four-colour project through the UI', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('FlashForge');

  await page.locator('input[type="file"]').setInputFiles(fixture);
  await expect(page.getByRole('heading', { name: 'File analysis' })).toBeVisible();
  await expect(page.getByText('Choose the target')).toBeVisible();

  // The default target for a four-colour source is the AD5X.
  await expect(page.getByRole('button', { name: /^FlashForge AD5X/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: /Convert for FlashForge AD5X/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Your Flash Studio project is ready' }),
  ).toBeVisible({ timeout: 60_000 });

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download .3mf' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/_ad5x\.3mf$/);

  await expect(page.getByText('Conversion report')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
});

test('creates a named G-code profile and applies it to a conversion', async ({ page, request }) => {
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Custom G-code profiles' }).click();
    await expect(page.getByRole('heading', { name: 'G-code profiles' })).toBeVisible();
    await page.getByRole('button', { name: 'New profile' }).first().click();
    await expect(page.getByRole('heading', { name: 'New G-code profile' })).toBeVisible();

    await page.getByLabel('Profile name').fill('E2E custom profile');
    await page.getByLabel('Start G-code').fill('; e2e custom start\nG28');
    await page.getByLabel('End G-code').fill('END_PRINT');
    await page.getByLabel('Post-processing script').fill('C:\\Tools\\add_md5.py');
    await page.getByRole('button', { name: 'Create profile' }).click();

    await expect(page.getByText('G-code profile created.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to profiles' }).click();
    await expect(page.getByRole('heading', { name: 'G-code profiles' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to converter' }).click();

    await page.locator('input[type="file"]').setInputFiles(fixture);
    await expect(page.getByRole('heading', { name: 'File analysis' })).toBeVisible();
    const profileSelect = page.getByLabel('G-code profile', { exact: true });
    await expect(profileSelect).toBeVisible();
    await profileSelect.selectOption({ label: 'E2E custom profile · DEFAULT' });

    await page.getByRole('button', { name: /Convert for FlashForge AD5X/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Your Flash Studio project is ready' }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      page.getByText(/Custom profile: E2E custom profile · .*post_process/),
    ).toBeVisible();
  } finally {
    await clearProfiles(request);
  }
});

test('edits and deletes a G-code profile from the profile page', async ({ page, request }) => {
  const created = await request.post('/api/gcode-profiles/ad5x/0.4', {
    data: {
      name: 'Edit me',
      notes: 'before edit',
      overrides: { machine_start_gcode: '; edit me\nG28' },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto('/#/profiles/ad5x/0.4');
  await expect(page.getByRole('heading', { name: 'G-code profiles' })).toBeVisible();
  await expect(page.getByText('Edit me')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit me' })).toBeVisible();

  await page.getByLabel('Profile name').fill('Edited profile');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('G-code profile saved.')).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete G-code profile?' })).toBeVisible();
  await page
    .getByRole('alertdialog', { name: 'Delete G-code profile?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByText('G-code profile deleted.')).toBeVisible();
  await expect(page.getByText('No G-code profiles for this target')).toBeVisible();
});

test('shows and navigates the plate preview carousel', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles(multiPlateFixture);
  await expect(page.getByRole('heading', { name: 'File analysis' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Build plate preview' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Preview of plate 1/ })).toBeVisible();
  await expect(page.getByText('Plate 1 of 3')).toBeVisible();

  await page.getByRole('button', { name: 'Next plate' }).click();
  await expect(page.getByRole('img', { name: /Preview of plate 2/ })).toBeVisible();
  await expect(page.getByText('Plate 2 of 3')).toBeVisible();

  await page.getByRole('button', { name: 'Previous plate' }).click();
  await expect(page.getByText('Plate 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Show plate 3' }).click();
  await expect(page.getByText('Plate 3 of 3')).toBeVisible();
});

test('rejects a non-3MF file with a clear message', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  });
  await expect(page.getByText('Only .3mf files are supported.')).toBeVisible();
});
