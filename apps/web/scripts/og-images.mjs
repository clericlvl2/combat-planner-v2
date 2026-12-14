import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..');
const LOCALES = ['en', 'de', 'es', 'fr', 'ja', 'ru'];
const WIDTH = 1200;
const HEIGHT = 630;
const BACKGROUND = '#F9F4EC';
const ACCENT = '#3D4E2B';
const FONT_ORIGIN = 'https://fonts.local';
const FONT_STYLES = [
  '@fontsource/unbounded/700.css',
  '@fontsource/rubik/400.css',
  '@fontsource/rubik/600.css',
  '@fontsource/noto-sans-jp/400.css',
  '@fontsource/noto-sans-jp/700.css',
];
const TYPES = { '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff' };

const icon = (await readFile(path.join(root, 'public', 'icon-512.png'))).toString('base64');

const page = (strings, locale) => `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="UTF-8" />
    ${FONT_STYLES.map((file) => `<link rel="stylesheet" href="${FONT_ORIGIN}/${file}" />`).join('\n    ')}
    <style>
      * { box-sizing: border-box; margin: 0; }
      body {
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        background: ${BACKGROUND};
        color: ${ACCENT};
        font-family: 'Rubik', 'Noto Sans JP', sans-serif;
        display: flex;
        border-left: 24px solid ${ACCENT};
      }
      main {
        flex: 1;
        padding: 72px 80px 72px 72px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 36px;
      }
      .brand { display: flex; align-items: center; gap: 28px; }
      .brand img { width: 120px; height: 120px; border-radius: 28px; }
      .name { font-family: 'Unbounded', sans-serif; font-weight: 700; font-size: 68px; }
      h1 { font-weight: 600; font-size: 60px; line-height: 1.15; }
      p { font-weight: 400; font-size: 36px; line-height: 1.3; opacity: 0.85; }
      :lang(ja) h1, :lang(ja) p { font-family: 'Noto Sans JP', sans-serif; }
      :lang(ja) h1 { font-weight: 700; }
    </style>
  </head>
  <body>
    <main>
      <div class="brand">
        <img alt="" src="data:image/png;base64,${icon}" />
        <span class="name">Combat Planner</span>
      </div>
      <h1>${strings.title}</h1>
      <p>${strings.tagline}</p>
    </main>
  </body>
</html>`;

const escapeHtml = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const browser = await chromium.launch();
const output = path.join(root, 'public', 'og');
await mkdir(output, { recursive: true });
try {
  for (const locale of LOCALES) {
    const landing = JSON.parse(
      await readFile(
        path.join(root, '..', '..', 'packages', 'ui', 'src', 'i18n', locale, 'Landing.json'),
        'utf8',
      ),
    );
    const html = page(
      { title: escapeHtml(landing.title), tagline: escapeHtml(landing.tagline) },
      locale,
    );
    const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } });
    const tab = await context.newPage();
    await tab.route(`${FONT_ORIGIN}/**`, async (route) => {
      const file = new URL(route.request().url()).pathname;
      try {
        const body = await readFile(path.join(root, 'node_modules', file));
        await route.fulfill({
          body,
          contentType: TYPES[path.extname(file)] ?? 'application/octet-stream',
          headers: { 'access-control-allow-origin': '*' },
        });
      } catch {
        await route.fulfill({ status: 404 });
      }
    });
    await tab.route('https://page.local/**', (route) =>
      route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }),
    );
    await tab.goto('https://page.local/og.html', { waitUntil: 'networkidle' });
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: path.join(output, `${locale}.png`) });
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`wrote ${LOCALES.length} images into ${output}`);
