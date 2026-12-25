import { LOCALES, isLocale, publicPath } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export type HeadPage = 'landing' | 'about' | 'app' | 'play';

export type Translate = (namespace: 'Landing' | 'About', key: string) => string;

export interface HeadTag {
  tag: 'title' | 'meta' | 'link' | 'script';
  attributes: Record<string, string>;
  text?: string;
}

const IMAGE_WIDTH = '1200';
const IMAGE_HEIGHT = '630';
const ICON_SIZE = '512';
const COMBAT_TITLE = '%COMBAT_TITLE%';

const OPEN_GRAPH_LOCALES: Record<Locale, string> = {
  ru: 'ru_RU',
  en: 'en_US',
  de: 'de_DE',
  es: 'es_ES',
  fr: 'fr_FR',
  ja: 'ja_JP',
};

export const MANAGED_HEAD_SELECTOR = [
  'title',
  'link[rel="canonical"]',
  'link[rel="alternate"][hreflang]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'script[type="application/ld+json"]',
].join(', ');

const meta = (key: 'name' | 'property', name: string, content: string): HeadTag => ({
  tag: 'meta',
  attributes: { [key]: name, content },
});

const playTags = (origin: string): HeadTag[] => [
  { tag: 'title', attributes: {}, text: COMBAT_TITLE },
  meta('property', 'og:site_name', 'Combat Planner'),
  meta('property', 'og:title', COMBAT_TITLE),
  meta('property', 'og:image', `${origin}/icon-512.png`),
  meta('property', 'og:image:width', ICON_SIZE),
  meta('property', 'og:image:height', ICON_SIZE),
  meta('name', 'twitter:card', 'summary'),
];

export function headTags(locale: Locale, page: HeadPage, t: Translate, origin: string): HeadTag[] {
  if (page === 'play') return playTags(origin);
  const title =
    page === 'about'
      ? `${t('About', 'headTitle')} — Combat Planner`
      : `Combat Planner — ${t('Landing', 'title')}`;
  const tags: HeadTag[] = [{ tag: 'title', attributes: {}, text: title }];
  const canonical = page === 'app' ? null : `${origin}${publicPath(locale, page)}`;
  if (canonical !== null && page !== 'app') {
    tags.push({ tag: 'link', attributes: { rel: 'canonical', href: canonical } });
    for (const lang of LOCALES) {
      tags.push({
        tag: 'link',
        attributes: {
          rel: 'alternate',
          hreflang: lang,
          href: `${origin}${publicPath(lang, page)}`,
        },
      });
    }
    tags.push({
      tag: 'link',
      attributes: {
        rel: 'alternate',
        hreflang: 'x-default',
        href: `${origin}${publicPath('en', page)}`,
      },
    });
  }
  tags.push(
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', 'Combat Planner'),
  );
  if (canonical) tags.push(meta('property', 'og:url', canonical));
  tags.push(
    meta('property', 'og:title', title),
    meta('property', 'og:image', `${origin}/og/${locale}-v2.png`),
    meta('property', 'og:image:width', IMAGE_WIDTH),
    meta('property', 'og:image:height', IMAGE_HEIGHT),
    meta('property', 'og:locale', OPEN_GRAPH_LOCALES[locale]),
    ...LOCALES.filter((lang) => lang !== locale).map((lang) =>
      meta('property', 'og:locale:alternate', OPEN_GRAPH_LOCALES[lang]),
    ),
    meta('name', 'twitter:card', 'summary_large_image'),
  );
  if (page === 'landing' && canonical) {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Combat Planner',
      url: canonical,
      description: t('About', 'description'),
      applicationCategory: 'GameApplication',
      operatingSystem: 'Web',
      inLanguage: locale,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    };
    tags.push({
      tag: 'script',
      attributes: { type: 'application/ld+json' },
      text: JSON.stringify(data).replaceAll('<', '\\u003c'),
    });
  }
  return tags;
}

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export function headHtml(tags: readonly HeadTag[]): string {
  return tags
    .map(({ tag, attributes, text }) => {
      const attrs = Object.entries(attributes)
        .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
        .join('');
      if (tag === 'meta' || tag === 'link') return `<${tag}${attrs} />`;
      const body = tag === 'script' ? (text ?? '') : escapeHtml(text ?? '');
      return `<${tag}${attrs}>${body}</${tag}>`;
    })
    .join('\n    ');
}

export interface HeadDocument {
  head: {
    querySelectorAll(selector: string): Iterable<{ remove(): void }>;
    append(...nodes: unknown[]): void;
  };
  createElement(tag: string): {
    setAttribute(name: string, value: string): void;
    textContent: string | null;
  };
}

export function applyHead(document: HeadDocument, tags: readonly HeadTag[]): void {
  for (const element of document.head.querySelectorAll(MANAGED_HEAD_SELECTOR)) {
    element.remove();
  }
  document.head.append(
    ...tags.map(({ tag, attributes, text }) => {
      const element = document.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      if (text !== undefined) element.textContent = text;
      return element;
    }),
  );
}

export interface HeadRouterState {
  matches: readonly { route: { id: string } }[];
  errors: unknown;
  navigation: { state: string };
}

export function pageOf({ matches, errors }: HeadRouterState): HeadPage {
  if (errors !== null) return 'app';
  const ids = matches.map(({ route }) => route.id);
  if (ids.some((id) => id.startsWith('home-'))) return 'landing';
  if (ids.some((id) => id.startsWith('about-'))) return 'about';
  if (ids.includes('play')) return 'play';
  return 'app';
}

export interface HeadRouter {
  state: HeadRouterState;
  subscribe(subscriber: (state: HeadRouterState) => void): () => void;
}

export interface HeadLanguage {
  language: string;
  getFixedT(language: string, namespace: string): (key: string) => string;
  on(event: 'languageChanged', listener: (language: string) => void): void;
  off(event: 'languageChanged', listener: (language: string) => void): void;
}

export function followHead(
  router: HeadRouter,
  i18n: HeadLanguage,
  document: HeadDocument,
  origin: string,
): () => void {
  let page = pageOf(router.state);
  let served = true;
  const apply = () => {
    if (page === 'play' && served) return;
    served = false;
    const locale: Locale = isLocale(i18n.language) ? i18n.language : 'en';
    const t: Translate = (namespace, key) => i18n.getFixedT(locale, namespace)(key);
    applyHead(document, headTags(locale, page === 'play' ? 'app' : page, t, origin));
  };
  const onRoute = (state: HeadRouterState) => {
    if (state.navigation.state !== 'idle') return;
    page = pageOf(state);
    apply();
  };
  apply();
  const unsubscribe = router.subscribe(onRoute);
  i18n.on('languageChanged', apply);
  return () => {
    unsubscribe();
    i18n.off('languageChanged', apply);
  };
}

export interface FollowHeadProps {
  router: HeadRouter;
}

export function FollowHead({ router }: FollowHeadProps) {
  const { i18n } = useTranslation();
  useEffect(() => followHead(router, i18n, document, window.location.origin), [router, i18n]);
  return null;
}
