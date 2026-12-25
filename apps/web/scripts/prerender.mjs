import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const ABOUT_ENTRY = 'src/pages/about.tsx';

const { renderPage, renderPlayHead, renderShellHead, LOCALES } = await import(
  pathToFileURL(path.join(root, 'dist-ssr', 'prerender.js')).href
);
const shell = await readFile(path.join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(path.join(dist, '.vite', 'manifest.json'), 'utf8'));

function chunksOf(entry) {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key) || !manifest[key]) return;
    seen.add(key);
    for (const imported of manifest[key].imports ?? []) visit(imported);
  };
  visit(entry);
  return [...seen].map((key) => manifest[key]);
}

function aboutAssets() {
  const chunks = chunksOf(ABOUT_ENTRY).filter((chunk) => !shell.includes(`/${chunk.file}`));
  const styles = [...new Set(chunks.flatMap((chunk) => chunk.css ?? []))];
  const scripts = chunks.map((chunk) => chunk.file);
  return [
    ...styles.map((file) => `<link rel="stylesheet" crossorigin href="/${file}" />`),
    ...scripts.map((file) => `<link rel="modulepreload" crossorigin href="/${file}" />`),
  ].join('\n    ');
}

const withoutShellHead = shell
  .replace(/<title>[\s\S]*?<\/title>\s*/, '')
  .replace(/<meta\s+property="og:[^"]*"[\s\S]*?\/>\s*/g, '')
  .replace(/<noscript>[\s\S]*?<\/noscript>\s*/, '');

function localeShell(locale, head) {
  return withoutShellHead
    .replace(/<html lang="[^"]*"/, `<html lang="${locale}"`)
    .replace('</head>', () => `  ${head}\n  </head>`);
}

function document(locale, page, { body, head }) {
  const marker = page === 'about' ? ' data-prerendered="about"' : '';
  const extra = page === 'about' ? `\n    ${aboutAssets()}` : '';
  const html = withoutShellHead
    .replace(
      /<html lang="[^"]*"/,
      `<html lang="${locale}" data-mantine-color-scheme="light"${marker}`,
    )
    .replace('</head>', () => `  ${head}${extra}\n  </head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  if (!html.includes(body)) throw new Error(`#root is missing in the shell for ${locale}/${page}`);
  return html;
}

for (const locale of LOCALES) {
  for (const page of ['landing', 'about']) {
    const rendered = await renderPage(locale, page);
    const target =
      page === 'landing'
        ? path.join(dist, 'prerendered', locale, 'index.html')
        : path.join(dist, 'prerendered', locale, 'about', 'index.html');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, document(locale, page, rendered));
  }
  const shellTarget = path.join(dist, 'prerendered', locale, 'shell.html');
  await mkdir(path.dirname(shellTarget), { recursive: true });
  await writeFile(shellTarget, localeShell(locale, renderShellHead(locale)));
  const playTarget = path.join(dist, 'prerendered', locale, 'play.html');
  await writeFile(playTarget, localeShell(locale, renderPlayHead(locale)));
}
console.log(
  `pre-rendered ${LOCALES.length * 2} pages and ${LOCALES.length} shells and ${LOCALES.length} player pages into ${path.join(dist, 'prerendered')}`,
);
