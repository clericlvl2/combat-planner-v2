import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '@combat-planner/api';
import type { ApiEnv } from '@combat-planner/api';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { createServerApp } from './app.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'combat-planner-server-'));
const staticDir = path.join(directory, 'dist');
const databasePath = path.join(directory, 'combat-planner.db');
const env: ApiEnv = {
  betterAuthSecret: 'test-secret',
  betterAuthUrl: 'http://localhost:3000',
  linkSecret: 'test-link-secret',
};

mkdirSync(staticDir);
writeFileSync(
  path.join(staticDir, 'index.html'),
  '<!doctype html><html lang="en"><title>Combat Planner</title><meta property="og:image" content="%SITE_ORIGIN%/og/ru.png"></html>',
);
mkdirSync(path.join(staticDir, 'prerendered', 'de', 'about'), { recursive: true });
mkdirSync(path.join(staticDir, 'assets'));
mkdirSync(path.join(staticDir, '.vite'));
writeFileSync(
  path.join(staticDir, 'prerendered', 'de', 'index.html'),
  '<!doctype html><html lang="de"><link rel="canonical" href="%SITE_ORIGIN%/de/"></html>',
);
writeFileSync(
  path.join(staticDir, 'prerendered', 'de', 'about', 'index.html'),
  '<!doctype html><html lang="de" data-prerendered="about"><link rel="canonical" href="%SITE_ORIGIN%/de/about"></html>',
);
writeFileSync(
  path.join(staticDir, 'prerendered', 'de', 'shell.html'),
  '<!doctype html><html lang="de"><title>Combat Planner — Kampftracker</title></html>',
);
writeFileSync(path.join(staticDir, 'assets', 'app.js'), 'export {};');
writeFileSync(path.join(staticDir, '.vite', 'manifest.json'), '{}');

const start = () =>
  createServerApp({ databasePath, staticRoot: path.relative(process.cwd(), staticDir), env });

const appliedMigrations = () => {
  const opened = openDatabase(databasePath);
  const row = opened.db.$client
    .prepare('select count(*) as count from __drizzle_migrations')
    .get() as { count: number };
  opened.close();
  return row.count;
};

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('server app', () => {
  it('migrates a fresh database and mounts the api under /api', async () => {
    const { app, close } = start();
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    close();
    expect(appliedMigrations()).toBe(8);
  });

  it('starts again on the same database without re-applying migrations', async () => {
    const { app, close } = start();
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    close();
    expect(appliedMigrations()).toBe(8);
  });

  it('serves index.html for client routes', async () => {
    const { app, close } = start();
    const response = await app.request('/combats/01J');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<title>Combat Planner</title>');
    close();
  });
});

const cookieOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');

const signUp = async (
  app: { request: (input: string, init?: RequestInit) => Response | Promise<Response> },
  email: string,
) =>
  app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: env.betterAuthUrl ?? '' },
    body: JSON.stringify({
      name: 'Dungeon Master',
      email,
      password: 'correct horse battery',
    }),
  });

describe('dispatch at /', () => {
  const dispatched = async (headers: Record<string, string> = {}, route = '/') => {
    const { app, close } = start();
    const response = await app.request(route, { headers });
    close();
    return response;
  };

  it('sends a guest without Accept-Language to /ru/', async () => {
    const response = await dispatched();
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/ru/');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
  });

  it('sends an empty Accept-Language to /ru/', async () => {
    expect((await dispatched({ 'accept-language': '' })).headers.get('location')).toBe('/ru/');
  });

  it('follows the Accept-Language q-values', async () => {
    const response = await dispatched({ 'accept-language': 'zh-CN,fr;q=0.3,de-DE;q=0.9' });
    expect(response.headers.get('location')).toBe('/de/');
  });

  it('skips q=0 entries', async () => {
    const response = await dispatched({ 'accept-language': 'de;q=0,es;q=0.1' });
    expect(response.headers.get('location')).toBe('/es/');
  });

  it('sends an unsupported language to /en/', async () => {
    expect((await dispatched({ 'accept-language': 'zh-CN' })).headers.get('location')).toBe('/en/');
  });

  it('prefers the cp_locale cookie', async () => {
    const response = await dispatched({ cookie: 'cp_locale=fr', 'accept-language': 'de' });
    expect(response.headers.get('location')).toBe('/fr/');
  });

  it('ignores a cp_locale cookie outside the locales', async () => {
    const response = await dispatched({ cookie: 'cp_locale=xx', 'accept-language': 'de' });
    expect(response.headers.get('location')).toBe('/de/');
  });

  it('dispatches /about the same way', async () => {
    const response = await dispatched({ 'accept-language': 'ja' }, '/about');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/ja/about');
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
  });

  it('redirects a signed-in user to /combats', async () => {
    const { app, close } = start();
    const signedUp = await signUp(app, 'dispatch@example.com');
    expect(signedUp.status).toBe(200);
    const response = await app.request('/', {
      headers: { cookie: `${cookieOf(signedUp)}; cp_locale=fr` },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/combats');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    close();
  });
});

describe('locale pages', () => {
  const fetched = async (route: string, headers: Record<string, string> = {}) => {
    const { app, close } = start();
    const response = await app.request(route, { headers, redirect: 'manual' });
    const text = await response.text();
    close();
    return { response, text };
  };

  it('serves the pre-rendered landing marked for a guest, with the request origin', async () => {
    const { response, text } = await fetched('/de/');
    expect(response.status).toBe(200);
    expect(text).toContain('<html data-boot="guest" lang="de">');
    expect(text).toContain('href="http://localhost/de/"');
    expect(text).not.toContain('%SITE_ORIGIN%');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Cookie');
    expect(response.headers.get('content-type')).toBe('text/html; charset=UTF-8');
  });

  it('serves the pre-rendered About without the guest mark', async () => {
    const { response, text } = await fetched('/de/about');
    expect(response.status).toBe(200);
    expect(text).toContain('data-prerendered="about"');
    expect(text).not.toContain('data-boot');
    expect(text).toContain('href="http://localhost/de/about"');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  it('falls back to the shell when a locale has no pre-rendered page', async () => {
    const landing = await fetched('/en/');
    expect(landing.response.status).toBe(200);
    expect(landing.text).toContain('<html data-boot="guest" lang="en">');
    expect(landing.text).toContain('content="http://localhost/og/ru.png"');
    const about = await fetched('/en/about');
    expect(about.response.status).toBe(200);
    expect(about.text).not.toContain('data-boot');
  });

  it('redirects /<lang> to /<lang>/ and keeps the query', async () => {
    const { response } = await fetched('/en?utm=1');
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('/en/?utm=1');
  });

  it('redirects /<lang>/about/ to /<lang>/about and keeps the query', async () => {
    const { response } = await fetched('/en/about/?a=b');
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('/en/about?a=b');
  });

  it('redirects a signed-in user from /<lang>/ to /combats', async () => {
    const { app, close } = start();
    const signedUp = await signUp(app, 'locale@example.com');
    const response = await app.request('/de/', { headers: { cookie: cookieOf(signedUp) } });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/combats');
    close();
  });

  it('serves robots.txt with the origin', async () => {
    const { response, text } = await fetched('/robots.txt');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(text).toBe('User-agent: *\nDisallow: /api/\nSitemap: http://localhost/sitemap.xml\n');
  });

  it('serves sitemap.xml with the twelve public pages', async () => {
    const { response, text } = await fetched('/sitemap.xml');
    expect(response.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    const locations = [...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(locations).toHaveLength(12);
    expect(locations).toContain('http://localhost/ja/');
    expect(locations).toContain('http://localhost/ja/about');
    expect(text).not.toContain('lastmod');
  });

  it('uses the configured site origin instead of the request origin', async () => {
    const { app, close } = createServerApp({
      databasePath,
      staticRoot: path.relative(process.cwd(), staticDir),
      siteOrigin: 'https://combatplanner.example/path',
      env,
    });
    const response = await app.request('/de/about');
    expect(await response.text()).toContain('href="https://combatplanner.example/de/about"');
    close();
  });
});

describe('shell and static files', () => {
  const fetched = async (route: string) => {
    const { app, close } = start();
    const response = await app.request(route);
    close();
    return response;
  };

  it.each(['/combats', '/combats/01J', '/combats/01J/play', '/library', '/settings', '/account'])(
    'serves the shell for %s with noindex and no guest mark',
    async (route) => {
      const response = await fetched(route);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
      const html = await response.text();
      expect(html).toContain('<title>Combat Planner</title>');
      expect(html).toContain('content="http://localhost/og/ru.png"');
      expect(html).not.toContain('data-boot');
    },
  );

  it('serves the shell in the language of the request', async () => {
    const { app, close } = start();
    const response = await app.request('/combats', { headers: { 'accept-language': 'de' } });
    close();
    expect(response.status).toBe(200);
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    const html = await response.text();
    expect(html).toContain('<html lang="de">');
    expect(html).toContain('<title>Combat Planner — Kampftracker</title>');
  });

  it.each(['/auth/sign-in', '/auth/sign-up'])('serves the shell for %s', async (route) => {
    const response = await fetched(route);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('answers an unknown path with the shell, 404 and noindex', async () => {
    const response = await fetched('/nowhere');
    expect(response.status).toBe(404);
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(await response.text()).toContain('<title>Combat Planner</title>');
  });

  it.each(['/prerendered/de/index.html', '/.vite/manifest.json', '/index.html'])(
    'does not serve %s directly',
    async (route) => {
      const response = await fetched(route);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain('<title>');
    },
  );

  it('caches /assets files for a year', async () => {
    const response = await fetched('/assets/app.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });
});

describe('security headers', () => {
  it.each(['/api/health', '/combats/01J'])('come with %s', async (route) => {
    const { app, close } = start();
    const response = await app.request(route);
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'content-security-policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "font-src 'self' data:; img-src 'self' data:; connect-src 'self'; " +
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    });
    close();
  });
});
