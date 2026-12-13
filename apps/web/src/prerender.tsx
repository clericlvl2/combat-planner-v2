import { LOCALES } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { FakeApiClient, createI18n, createQueryClient, scenario } from '@combat-planner/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { aboutLinks } from './about.ts';
import { AppProviders } from './providers.tsx';
import { createRoutes } from './router.tsx';

export { LOCALES };

export type PrerenderPage = 'landing' | 'about';

export interface RenderedPage {
  body: string;
  head: string;
}

const ORIGIN = '%SITE_ORIGIN%';
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 630;

const OPEN_GRAPH_LOCALES: Record<Locale, string> = {
  ru: 'ru_RU',
  en: 'en_US',
  de: 'de_DE',
  es: 'es_ES',
  fr: 'fr_FR',
  ja: 'ja_JP',
};

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const pathOf = (locale: Locale, page: PrerenderPage): string =>
  page === 'landing' ? `/${locale}/` : `/${locale}/about`;

const settled = (router: ReturnType<typeof createMemoryRouter>): Promise<void> =>
  new Promise((resolve) => {
    const idle = () => router.state.initialized && router.state.navigation.state === 'idle';
    if (idle()) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(() => {
      if (!idle()) return;
      unsubscribe();
      resolve();
    });
  });

async function renderBody(locale: Locale, page: PrerenderPage): Promise<string> {
  const api = new FakeApiClient({ scenario: scenario({ session: null }) });
  const queryClient = createQueryClient();
  queryClient.setQueryData(['session'], null);
  const routes = createRoutes(
    {
      api,
      queryClient,
      about: aboutLinks(import.meta.env),
      language: Promise.resolve(createI18n(locale)),
      reportError: () => undefined,
      guestLocale: () => locale,
    },
    () => router,
  );
  const router = createMemoryRouter(routes, { initialEntries: [pathOf(locale, page)] });
  try {
    await settled(router);
    return renderToString(
      createElement(AppProviders, {
        api,
        queryClient,
        locale,
        children: createElement(RouterProvider, { router }),
      }),
    );
  } finally {
    router.dispose();
  }
}

function renderHead(locale: Locale, page: PrerenderPage): string {
  const i18n = createI18n(locale);
  const landing = i18n.getFixedT(locale, 'Landing');
  const about = i18n.getFixedT(locale, 'About');
  const canonical = `${ORIGIN}${pathOf(locale, page)}`;
  const title =
    page === 'landing'
      ? `Combat Planner — ${landing('title')}`
      : `${about('title')} — Combat Planner`;
  const description = page === 'landing' ? landing('tagline') : about('description');
  const alternates = [
    ...LOCALES.map(
      (lang) => `<link rel="alternate" hreflang="${lang}" href="${ORIGIN}${pathOf(lang, page)}" />`,
    ),
    `<link rel="alternate" hreflang="x-default" href="${ORIGIN}${page === 'landing' ? '/' : '/about'}" />`,
  ];
  const otherLocales = LOCALES.filter((lang) => lang !== locale).map(
    (lang) => `<meta property="og:locale:alternate" content="${OPEN_GRAPH_LOCALES[lang]}" />`,
  );
  const lines = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    ...alternates,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Combat Planner" />',
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${ORIGIN}/og/${locale}.png" />`,
    `<meta property="og:image:width" content="${IMAGE_WIDTH}" />`,
    `<meta property="og:image:height" content="${IMAGE_HEIGHT}" />`,
    `<meta property="og:locale" content="${OPEN_GRAPH_LOCALES[locale]}" />`,
    ...otherLocales,
    '<meta name="twitter:card" content="summary_large_image" />',
  ];
  if (page === 'landing') {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Combat Planner',
      url: canonical,
      description: about('description'),
      applicationCategory: 'GameApplication',
      operatingSystem: 'Web',
      inLanguage: locale,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    };
    const json = JSON.stringify(data).replaceAll('<', '\\u003c');
    lines.push(`<script type="application/ld+json">${json}</script>`);
  }
  return lines.join('\n    ');
}

export async function renderPage(locale: Locale, page: PrerenderPage): Promise<RenderedPage> {
  return { body: await renderBody(locale, page), head: renderHead(locale, page) };
}
