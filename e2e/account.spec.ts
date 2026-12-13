import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { PASSWORD, signIn, signUp, uniqueClientIp, uniqueEmail } from './helpers.ts';
import { t } from './t.ts';

function patchResponse(page: Page, path: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname === path,
  );
}

const DE = { lng: 'de' } as const;
const EN = { lng: 'en' } as const;

test('a new account under ru-RU gets language ru and a Russian combat list', async ({ page }) => {
  await signUp(page);
  const session = await page.request.get('/api/auth/get-session');
  expect(session.ok()).toBe(true);
  expect(await session.json()).toMatchObject({ user: { language: 'ru' } });
  await expect(page.getByRole('heading', { level: 1, name: t('CombatList:title') })).toBeVisible();
  await expect(page.getByText(t('EmptyState:noCombatsTitle'))).toBeVisible();
});

test('a guest who switches to English on sign-in signs up with language en', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
  await page.goto('/auth/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: t('SignIn:title') })).toBeVisible();
  await page.getByRole('button', { name: t('LanguageSheet:current', { name: 'Русский' }) }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: t('SignIn:title', EN) })).toBeVisible();

  await page.getByRole('link', { name: t('SignIn:signUp', EN) }).click();
  await expect(page.getByRole('heading', { level: 1, name: t('SignUp:title', EN) })).toBeVisible();
  await page.getByLabel(t('SignUp:displayName', EN)).fill('Erin');
  await page.getByLabel(t('SignUp:email', EN)).fill(uniqueEmail());
  await page.getByLabel(t('SignUp:password', EN)).fill(PASSWORD);
  await page.getByRole('button', { name: t('SignUp:submit', EN) }).click();
  await expect(page).toHaveURL(/\/combats$/);
  const cookies = await page.context().cookies();
  expect(cookies.find(({ name }) => name === 'cp_locale')?.value).toBe('en');

  const session = await page.request.get('/api/auth/get-session');
  expect(await session.json()).toMatchObject({ user: { language: 'en' } });
  await expect(
    page.getByRole('heading', { level: 1, name: t('CombatList:title', EN) }),
  ).toBeVisible();
});

test('the language switches at once and stays after a reload', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: t('Settings:title') })).toBeVisible();
  const languages = page.getByRole('radiogroup', { name: t('Settings:language') });
  await expect(languages.getByRole('radio', { name: 'Русский' })).toBeChecked();

  const saved = patchResponse(page, '/api/settings');
  await languages.getByRole('radio', { name: 'Deutsch' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: t('Settings:title', DE) }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('radiogroup', { name: t('Settings:language', DE) })
      .getByRole('radio', { name: 'Deutsch' }),
  ).toBeChecked();
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ language: 'de' });

  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: t('Settings:title', DE) }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('radiogroup', { name: t('Settings:language', DE) })
      .getByRole('radio', { name: 'Deutsch' }),
  ).toBeChecked();

  await page.goto('/combats');
  await expect(
    page.getByRole('heading', { level: 1, name: t('CombatList:title', DE) }),
  ).toBeVisible();
  await expect(page.getByText(t('EmptyState:noCombatsTitle', DE))).toBeVisible();
});

test('the display name is renamed and kept after a reload', async ({ page }) => {
  await signUp(page, 'Dana');
  await page.goto('/account');
  const name = page.getByRole('textbox', { name: t('Account:displayName') });
  await expect(name).toHaveValue('Dana');

  const saved = patchResponse(page, '/api/account');
  await name.fill('Dana the Bold');
  await name.press('Enter');
  await name.blur();
  const response = await saved;
  expect(response.ok()).toBe(true);

  await page.reload();
  const session = await page.request.get('/api/auth/get-session');
  expect(session.ok()).toBe(true);
  expect(await session.json()).toMatchObject({ user: { name: 'Dana the Bold' } });
  await expect(page.getByRole('textbox', { name: t('Account:displayName') })).toHaveValue(
    'Dana the Bold',
  );
});

test('a deleted account lands on sign-in with the toast and its credentials stop working', async ({
  page,
}) => {
  const { email, password } = await signUp(page);
  await page.goto('/account');
  await page.getByRole('button', { name: t('Account:deleteAccount') }).click();
  const confirm = page.getByRole('alertdialog', { name: t('Dialog:deleteAccountTitle') });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: t('Dialog:cancel') }).click();
  await expect(confirm).toBeHidden();
  await expect(page).toHaveURL(/\/account$/);

  await page.getByRole('button', { name: t('Account:deleteAccount') }).click();
  await confirm.getByRole('button', { name: t('Dialog:delete') }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
  await expect(page.getByRole('status').getByText(t('Toast:accountDeleted'))).toBeVisible();

  await page.goto('/combats');
  await expect(page).toHaveURL(/\/auth\/sign-in$/);

  await signIn(page, email, password);
  await expect(page.getByText(t('SignIn:wrongCredentials'))).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
});

test('the device language set in Settings is the one after sign-out and on /', async ({ page }) => {
  const JA = { lng: 'ja' } as const;
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': uniqueClientIp() });
  await page.goto('/ja/');
  await page.getByRole('link', { name: t('Landing:signUp', JA) }).click();
  await expect(page).toHaveURL(/\/auth\/sign-up$/);
  await page.getByLabel(t('SignUp:displayName', JA)).fill('Dana');
  await page.getByLabel(t('SignUp:email', JA)).fill(uniqueEmail());
  await page.getByLabel(t('SignUp:password', JA)).fill(PASSWORD);
  await page.getByRole('button', { name: t('SignUp:submit', JA) }).click();
  await expect(page).toHaveURL(/\/combats$/);

  await page.goto('/settings');
  const saved = patchResponse(page, '/api/settings');
  await page
    .getByRole('radiogroup', { name: t('Settings:language', JA) })
    .getByRole('radio', { name: 'English' })
    .click();
  await saved;
  await expect(
    page.getByRole('heading', { level: 1, name: t('Settings:title', EN) }),
  ).toBeVisible();

  await page.goto('/account');
  await page.getByRole('button', { name: t('Account:signOut', EN), exact: true }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/en\/$/);
});

test('signing in to an account in another language leaves the device language', async ({
  page,
  browser,
}) => {
  const { email, password } = await signUp(page);
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    locale: 'de-DE',
    extraHTTPHeaders: { 'x-forwarded-for': uniqueClientIp() },
  });
  try {
    const other = await context.newPage();
    await other.goto('/auth/sign-in');
    await other.getByLabel(t('SignIn:email', DE)).fill(email);
    await other.getByLabel(t('SignIn:password', DE)).fill(password);
    await other.getByRole('button', { name: t('SignIn:submit', DE), exact: true }).click();
    await expect(other).toHaveURL(/\/combats$/);
    await expect(
      other.getByRole('heading', { level: 1, name: t('CombatList:title') }),
    ).toBeVisible();

    await other.goto('/account');
    await other.getByRole('button', { name: t('Account:signOut'), exact: true }).click();
    await expect(other).toHaveURL(/\/de\/$/);
  } finally {
    await context.close();
  }
});

test('a DM tab that signs out follows the language saved in another tab', async ({ page }) => {
  await signUp(page);
  const other = await page.context().newPage();
  await other.goto('/account');
  await expect(other.getByRole('heading', { level: 1, name: t('Account:title') })).toBeVisible();

  await page.goto('/settings');
  const saved = patchResponse(page, '/api/settings');
  await page
    .getByRole('radiogroup', { name: t('Settings:language') })
    .getByRole('radio', { name: 'Deutsch' })
    .click();
  await saved;

  await other.getByRole('button', { name: t('Account:signOut'), exact: true }).click();
  await expect(other).toHaveURL(/\/de\/$/);
});
