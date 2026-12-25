import { createI18n } from '@combat-planner/ui';
import { describe, expect, it } from 'vite-plus/test';
import { followHead, headTags, pageOf } from './head.ts';
import type { HeadDocument, HeadRouterState, HeadTag, Translate } from './head.ts';

const ORIGIN = 'https://example.test';

class FakeElement {
  attributes = new Map<string, string>();
  textContent: string | null = null;
  readonly tag: string;
  private readonly owner: FakeElement[];
  constructor(tag: string, owner: FakeElement[]) {
    this.tag = tag;
    this.owner = owner;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  remove() {
    this.owner.splice(this.owner.indexOf(this), 1);
  }
}

function fakeDocument() {
  const children: FakeElement[] = [];
  const document: HeadDocument = {
    head: {
      querySelectorAll: () => [...children],
      append: (...nodes) => children.push(...(nodes as FakeElement[])),
    },
    createElement: (tag) => new FakeElement(tag, children),
  };
  const title = () => children.find((element) => element.tag === 'title')?.textContent;
  const meta = (name: string) =>
    children
      .find(
        (element) =>
          element.attributes.get('property') === name || element.attributes.get('name') === name,
      )
      ?.attributes.get('content');
  const count = (rel: string) =>
    children.filter((element) => element.attributes.get('rel') === rel).length;
  return { document, title, meta, count };
}

const state = (ids: string[], errors: unknown = null): HeadRouterState => ({
  matches: ids.map((id) => ({ route: { id } })),
  errors,
  navigation: { state: 'idle' },
});

function fakeRouter(initial: HeadRouterState) {
  const subscribers: ((next: HeadRouterState) => void)[] = [];
  const router = {
    state: initial,
    subscribe: (subscriber: (next: HeadRouterState) => void) => {
      subscribers.push(subscriber);
      return () => undefined;
    },
    go: (next: HeadRouterState) => {
      router.state = next;
      for (const subscriber of subscribers) subscriber(next);
    },
  };
  return router;
}

const translate =
  (locale: 'en' | 'de'): Translate =>
  (namespace, key) =>
    createI18n(locale).getFixedT(locale, namespace)(key);

const find = (tags: HeadTag[], rel: string) =>
  tags.filter((tag) => tag.attributes.rel === rel).map((tag) => tag.attributes.href);

describe('pageOf', () => {
  it('tells the landing, the about page and the app apart', () => {
    expect(pageOf(state(['root', 'locale-de', 'home-de']))).toBe('landing');
    expect(pageOf(state(['root', 'locale-de', 'about-de']))).toBe('about');
    expect(pageOf(state(['root', 'dm', 'combats']))).toBe('app');
    expect(pageOf(state(['root', 'play']))).toBe('play');
    expect(pageOf(state(['root', 'locale-de', 'home-de'], { root: new Error() }))).toBe('app');
  });
});

describe('headTags', () => {
  it('links every language of a public page', () => {
    const tags = headTags('de', 'about', translate('de'), ORIGIN);
    expect(find(tags, 'canonical')).toEqual([`${ORIGIN}/de/about`]);
    expect(find(tags, 'alternate')).toEqual(
      ['/en/about', '/de/about', '/es/about', '/fr/about', '/ja/about', '/about', '/en/about'].map(
        (path) => `${ORIGIN}${path}`,
      ),
    );
  });

  it('titles About after what the app does', () => {
    const tags = headTags('en', 'about', translate('en'), ORIGIN);
    expect(tags.find((tag) => tag.tag === 'title')?.text).toBe(
      'Initiative tracker features for 13th Age — Combat Planner',
    );
  });

  it.each(['landing', 'about', 'app'] as const)('gives the %s page no description', (kind) => {
    const tags = headTags('de', kind, translate('de'), ORIGIN);
    const names = tags.map(({ attributes }) => attributes.name ?? attributes.property);
    expect(names).not.toContain('description');
    expect(names).not.toContain('og:description');
    expect(
      tags.find(({ attributes }) => attributes.property === 'og:image')?.attributes.content,
    ).toBe(`${ORIGIN}/og/de-v2.png`);
  });

  it('gives the player page the combat title and the icon, and no description', () => {
    const tags = headTags('de', 'play', translate('de'), ORIGIN);
    expect(tags.find((tag) => tag.tag === 'title')?.text).toBe('%COMBAT_TITLE%');
    expect(
      Object.fromEntries(
        tags
          .filter((tag) => tag.tag === 'meta')
          .map(({ attributes }) => [attributes.property ?? attributes.name, attributes.content]),
      ),
    ).toEqual({
      'og:site_name': 'Combat Planner',
      'og:title': '%COMBAT_TITLE%',
      'og:image': `${ORIGIN}/icon-512.png`,
      'og:image:width': '512',
      'og:image:height': '512',
      'twitter:card': 'summary',
    });
  });

  it('gives an app page a translated title without canonical or alternates', () => {
    const tags = headTags('en', 'app', translate('en'), ORIGIN);
    expect(tags.find((tag) => tag.tag === 'title')?.text).toBe(
      'Combat Planner — A combat tracker for 13th Age',
    );
    expect(find(tags, 'canonical')).toEqual([]);
    expect(find(tags, 'alternate')).toEqual([]);
    expect(tags.some((tag) => tag.tag === 'script')).toBe(false);
  });
});

describe('followHead', () => {
  it('leaves the served head of the player page alone', async () => {
    const i18n = createI18n('en');
    const page = fakeDocument();
    const router = fakeRouter(state(['root', 'play']));
    const stop = followHead(router, i18n, page.document, ORIGIN);
    await i18n.changeLanguage('de');
    expect(page.title()).toBeUndefined();
    router.go(state(['root', 'dm', 'combats']));
    expect(page.title()).toBe(`Combat Planner — ${translate('de')('Landing', 'title')}`);
    stop();
  });

  it('replaces the head of a public page when the player page follows it', () => {
    const i18n = createI18n('en');
    const page = fakeDocument();
    const router = fakeRouter(state(['root', 'locale-en', 'about-en']));
    const stop = followHead(router, i18n, page.document, ORIGIN);
    router.go(state(['root', 'play']));
    expect(page.title()).toBe('Combat Planner — A combat tracker for 13th Age');
    expect(page.count('canonical')).toBe(0);
    expect(page.count('alternate')).toBe(0);
    stop();
  });

  it('rewrites the head when the language changes', async () => {
    const i18n = createI18n('en');
    const page = fakeDocument();
    const router = fakeRouter(state(['root', 'dm', 'combats']));
    const stop = followHead(router, i18n, page.document, ORIGIN);
    expect(page.title()).toBe('Combat Planner — A combat tracker for 13th Age');
    await i18n.changeLanguage('de');
    const german = translate('de')('Landing', 'title');
    expect(page.title()).toBe(`Combat Planner — ${german}`);
    expect(page.meta('og:title')).toBe(`Combat Planner — ${german}`);
    expect(page.meta('og:locale')).toBe('de_DE');
    stop();
  });

  it('rewrites the head when the route changes', () => {
    const i18n = createI18n('en');
    const page = fakeDocument();
    const router = fakeRouter(state(['root', 'locale-en', 'about-en']));
    const stop = followHead(router, i18n, page.document, ORIGIN);
    expect(page.count('canonical')).toBe(1);
    router.go(state(['root', 'dm', 'combats']));
    expect(page.title()).toBe('Combat Planner — A combat tracker for 13th Age');
    expect(page.count('canonical')).toBe(0);
    expect(page.count('alternate')).toBe(0);
    stop();
  });
});
