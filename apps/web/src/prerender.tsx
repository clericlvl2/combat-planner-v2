import { LOCALES, publicPath } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { FakeApiClient, createI18n, createQueryClient, scenario } from '@combat-planner/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { aboutLinks } from './about.ts';
import { headHtml, headTags } from './head.ts';
import type { HeadPage, Translate } from './head.ts';
import { AppProviders } from './providers.tsx';
import { createRoutes } from './router.tsx';

export { LOCALES };

export type PrerenderPage = 'landing' | 'about';

export interface RenderedPage {
  body: string;
  head: string;
}

const ORIGIN = '%SITE_ORIGIN%';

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
  const router = createMemoryRouter(routes, { initialEntries: [publicPath(locale, page)] });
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

function headFor(locale: Locale, page: HeadPage): string {
  const i18n = createI18n(locale);
  const t: Translate = (namespace, key) => i18n.getFixedT(locale, namespace)(key);
  return headHtml(headTags(locale, page, t, ORIGIN));
}

export const renderShellHead = (locale: Locale): string => headFor(locale, 'app');

export const renderPlayHead = (locale: Locale): string => headFor(locale, 'play');

export async function renderPage(locale: Locale, page: PrerenderPage): Promise<RenderedPage> {
  return { body: await renderBody(locale, page), head: headFor(locale, page) };
}
