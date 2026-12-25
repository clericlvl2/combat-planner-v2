import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { SessionResolver } from '@combat-planner/api';
import {
  LOCALES,
  ROOT_LOCALE,
  isLocale,
  localeFromCookie,
  localeFromRequest,
  publicPath,
} from '@combat-planner/api/client';
import type { Locale, PublicPage } from '@combat-planner/api/client';
import { Hono } from 'hono';
import type { Context } from 'hono';

export const GUEST_BOOT_ATTRIBUTE = 'data-boot="guest"';
const escapeAttribute = (value: string): string =>
  value.replace(/[&"<>']/g, (char) => `&#${char.charCodeAt(0)};`);

const SITE_ORIGIN_PLACEHOLDER = '%SITE_ORIGIN%';
const COMBAT_TITLE_PLACEHOLDER = '%COMBAT_TITLE%';
const DEFAULT_PLAY_TITLE = 'Combat Planner';

export const markGuest = (html: string): string =>
  html.replace(/<html\b/i, `<html ${GUEST_BOOT_ATTRIBUTE}`);

export interface PublicPagesOptions {
  auth: SessionResolver;
  staticRoot: string;
  siteOrigin?: string;
  combatTitle: (combatId: string, token: string) => string | null;
}

const LANGUAGE_PATTERN = LOCALES.filter((locale) => locale !== ROOT_LOCALE).join('|');
const HTML_TYPE = 'text/html; charset=UTF-8';

const CLIENT_ROUTES: readonly RegExp[] = [
  /^\/combats\/?$/,
  /^\/combats\/[^/]+\/?$/,
  /^\/combats\/[^/]+\/play\/?$/,
  /^\/library\/?$/,
  /^\/settings\/?$/,
  /^\/account\/?$/,
  /^\/auth\/sign-in\/?$/,
  /^\/auth\/sign-up\/?$/,
];

const isClientRoute = (pathname: string): boolean =>
  CLIENT_ROUTES.some((pattern) => pattern.test(pathname));

const originOf = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
};

function robotsText(origin: string): string {
  return `User-agent: *\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`;
}

function sitemapXml(origin: string): string {
  const urls = LOCALES.flatMap((lang) => [
    `${origin}${publicPath(lang, 'landing')}`,
    `${origin}${publicPath(lang, 'about')}`,
  ]);
  const entries = urls.map((url) => `  <url><loc>${url}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

export function publicPages({ auth, staticRoot, siteOrigin, combatTitle }: PublicPagesOptions) {
  const files = new Map<string, Promise<string>>();
  const fixedOrigin = originOf(siteOrigin);

  const read = (relative: string): Promise<string> => {
    const known = files.get(relative);
    if (known) return known;
    const reading = readFile(path.resolve(staticRoot, relative), 'utf8');
    reading.catch(() => {
      files.delete(relative);
    });
    files.set(relative, reading);
    return reading;
  };

  const originFor = (c: Context): string => fixedOrigin ?? new URL(c.req.url).origin;

  const withOrigin = (html: string, c: Context): string =>
    html.replaceAll(SITE_ORIGIN_PLACEHOLDER, escapeAttribute(originFor(c)));

  const pageOrShell = async (relative: string): Promise<string> => {
    try {
      return await read(relative);
    } catch {
      return read('index.html');
    }
  };

  const sessionOf = (c: Context) =>
    auth.api.getSession({ headers: c.req.raw.headers }).catch(() => null);

  const hasSession = async (c: Context): Promise<boolean> => Boolean(await sessionOf(c));

  const search = (c: Context): string => new URL(c.req.url).search;

  const redirectTo = (c: Context, pathname: string) => c.redirect(`${pathname}${search(c)}`, 301);

  const dispatchHeaders = (c: Context): void => {
    c.header('Cache-Control', 'no-store');
    c.header('Vary', 'Cookie');
  };

  const otherLocale = (c: Context): Locale | null => {
    const chosen = localeFromCookie(c.req.header('cookie'));
    return chosen === ROOT_LOCALE ? null : chosen;
  };

  const toOtherLocale = (c: Context, locale: Locale, page: PublicPage) =>
    c.redirect(`${publicPath(locale, page)}${search(c)}`, 302);

  const retired = (c: Context, pathname: string) => {
    c.header('Cache-Control', 'no-cache');
    return redirectTo(c, pathname);
  };

  const landing = async (c: Context, locale: Locale) => {
    const html = await pageOrShell(`prerendered/${locale}/index.html`);
    c.header('Content-Type', HTML_TYPE);
    return c.body(markGuest(withOrigin(html, c)));
  };

  const about = async (c: Context, locale: Locale) => {
    const html = await pageOrShell(`prerendered/${locale}/about/index.html`);
    c.header('Content-Type', HTML_TYPE);
    return c.body(withOrigin(html, c));
  };

  const dispatchLocale = (c: Context): Locale =>
    localeFromRequest({
      cookieHeader: c.req.header('cookie'),
      acceptLanguage: c.req.header('accept-language'),
    });

  const viewerLocale = async (c: Context): Promise<Locale> => {
    const session = await sessionOf(c);
    const accountLanguage = (session?.user as { language?: unknown } | undefined)?.language;
    return isLocale(accountLanguage) ? accountLanguage : dispatchLocale(c);
  };

  const language = (c: Context): Locale => c.req.param('lang') as Locale;

  const appPageHeaders = (c: Context): void => {
    c.header('X-Robots-Tag', 'noindex');
    c.header('Vary', 'Cookie, Accept-Language');
    c.header('Content-Type', HTML_TYPE);
  };

  const playPage = async (c: Context, combatId: string) => {
    const locale = await viewerLocale(c);
    const token = c.req.query('t');
    const linked = token ? combatTitle(combatId, token) : null;
    const title = linked?.trim() ? linked : DEFAULT_PLAY_TITLE;
    const html = withOrigin(await pageOrShell(`prerendered/${locale}/play.html`), c);
    c.header('Cache-Control', 'no-store');
    appPageHeaders(c);
    return c.body(html.replaceAll(COMBAT_TITLE_PLACEHOLDER, () => escapeAttribute(title)));
  };

  const routes = new Hono()
    .get('/', async (c) => {
      dispatchHeaders(c);
      if (await hasSession(c)) return c.redirect(`/combats${search(c)}`, 302);
      const chosen = otherLocale(c);
      return chosen ? toOtherLocale(c, chosen, 'landing') : landing(c, ROOT_LOCALE);
    })
    .get('/about', async (c) => {
      dispatchHeaders(c);
      const chosen = otherLocale(c);
      if (chosen && !(await hasSession(c))) return toOtherLocale(c, chosen, 'about');
      return about(c, ROOT_LOCALE);
    })
    .get('/home', (c) => c.redirect('/', 302))
    .get('/combats/:id/play', (c) => playPage(c, c.req.param('id')))
    .get('/combats/:id/play/', (c) => playPage(c, c.req.param('id')))
    .get(`/${ROOT_LOCALE}`, (c) => retired(c, '/'))
    .get(`/${ROOT_LOCALE}/`, (c) => retired(c, '/'))
    .get(`/${ROOT_LOCALE}/about`, (c) => retired(c, '/about'))
    .get(`/${ROOT_LOCALE}/about/`, (c) => retired(c, '/about'))
    .get('/about/', (c) => retired(c, '/about'))
    .get(`/:lang{${LANGUAGE_PATTERN}}`, (c) => redirectTo(c, publicPath(language(c), 'landing')))
    .get(`/:lang{${LANGUAGE_PATTERN}}/about/`, (c) =>
      redirectTo(c, publicPath(language(c), 'about')),
    )
    .get(`/:lang{${LANGUAGE_PATTERN}}/`, async (c) => {
      c.header('Cache-Control', 'no-store');
      c.header('Vary', 'Cookie');
      if (await hasSession(c)) return c.redirect('/combats', 302);
      return landing(c, language(c));
    })
    .get(`/:lang{${LANGUAGE_PATTERN}}/about`, (c) => {
      c.header('Cache-Control', 'no-cache');
      return about(c, language(c));
    })
    .get('/robots.txt', (c) => {
      c.header('Content-Type', 'text/plain; charset=utf-8');
      return c.body(robotsText(escapeAttribute(originFor(c))));
    })
    .get('/sitemap.xml', (c) => {
      c.header('Content-Type', 'application/xml; charset=utf-8');
      return c.body(sitemapXml(escapeAttribute(originFor(c))));
    });

  const shell = async (c: Context) => {
    const locale = await viewerLocale(c);
    const html = withOrigin(await pageOrShell(`prerendered/${locale}/shell.html`), c);
    appPageHeaders(c);
    return c.body(html, isClientRoute(new URL(c.req.url).pathname) ? 200 : 404);
  };

  return { routes, shell };
}
