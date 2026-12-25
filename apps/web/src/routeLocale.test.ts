import {
  DM_ACCOUNT,
  FakeApiClient,
  createI18n,
  createQueryClient,
  scenario,
  settingsActions,
} from '@combat-planner/ui';
import type { Locale } from '@combat-planner/api/client';
import type { ReactElement } from 'react';
import { RouterContextProvider, createMemoryRouter } from 'react-router';
import type { LoaderFunctionArgs, RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createRoutes } from './router.tsx';
import { watchRouteLocale } from './routeLocale.ts';
import type { LocaleRouter, LocaleRouterState } from './routeLocale.ts';

const COMBAT_ID = '01JA0000000000000000000001';
const BROWSER_LOCALE = 'de';
const DM_LANGUAGE = 'ru';
const DM = { ...DM_ACCOUNT, language: DM_LANGUAGE } as const;
const DM_SESSION = {
  userId: DM.userId,
  email: DM.email,
  displayName: DM.displayName,
  language: DM.language,
};

type MemoryRouter = ReturnType<typeof createMemoryRouter>;

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const settled = (router: MemoryRouter): Promise<void> =>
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

async function start(
  path: string,
  signedIn = true,
  prepare: (api: FakeApiClient) => void = () => undefined,
  dmChildren: RouteObject[] = [],
) {
  const api = new FakeApiClient({
    scenario: scenario({
      session: signedIn ? DM_SESSION : null,
      accounts: [DM],
      settings: { language: DM_LANGUAGE },
    }),
  });
  prepare(api);
  const queryClient = createQueryClient();
  const i18n = createI18n(BROWSER_LOCALE);
  let tab: Locale = BROWSER_LOCALE;
  const routes = createRoutes(
    {
      api,
      queryClient,
      about: { version: '2.0.0', sourceUrl: 'https://s.example' },
      language: Promise.resolve(i18n),
      reportError: () => undefined,
      guestLocale: () => tab,
    },
    () => router,
  );
  routes[0]?.children?.find(({ id }) => id === 'dm')?.children?.push(...dmChildren);
  const router: MemoryRouter = createMemoryRouter(routes, { initialEntries: [path] });
  cleanups.push(
    watchRouteLocale(
      router,
      i18n,
      () => tab,
      (next) => {
        tab = next;
      },
      () => Boolean(queryClient.getQueryData(['session'])),
    ),
    () => router.dispose(),
  );
  await settled(router);
  return { api, queryClient, router, i18n };
}

const recordDmFirstFrames = (router: MemoryRouter, i18n: { language: string }): string[] => {
  const frames: string[] = [];
  let onDm = router.state.matches.some(({ route }) => route.id === 'dm');
  const stop = router.subscribe((state) => {
    if (state.navigation.state !== 'idle') return;
    const enteredDm = state.matches.some(({ route }) => route.id === 'dm');
    if (enteredDm && !onDm) frames.push(i18n.language);
    onDm = enteredDm;
  });
  cleanups.push(stop);
  return frames;
};

const go = async (router: MemoryRouter, path: string) => {
  await router.navigate(path);
  await settled(router);
};

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const failSessionOnce = (api: FakeApiClient) => {
  vi.spyOn(api.auth, 'session').mockRejectedValueOnce(new Error('offline'));
};

const failingDmPage: RouteObject = {
  id: 'failing',
  path: 'failing',
  loader: () => {
    throw new Error('page failed');
  },
};

const LOADER_URL = `http://localhost/combats/${COMBAT_ID}/play?t=token-1`;

const loaderArgs = {
  request: new Request(LOADER_URL),
  url: new URL(LOADER_URL),
  pattern: '/combats/:id/play',
  params: { id: COMBAT_ID },
  context: new RouterContextProvider(),
} as LoaderFunctionArgs;

const pagesOutsideDm = (routes: RouteObject[]): RouteObject[] =>
  routes
    .filter(({ id }) => id !== 'dm')
    .flatMap((route) => {
      const handle = route.handle as { locale?: string } | undefined;
      return handle?.locale ? (route.children ?? []) : [route];
    });

const holdSession = (api: FakeApiClient): (() => void) => {
  const session = api.auth.session.bind(api.auth);
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(api.auth, 'session').mockImplementationOnce(async () => {
    await gate;
    return session();
  });
  return release;
};

describe('watchRouteLocale', () => {
  it('restores the browser language on sign-in after a DM in ru signs out', async () => {
    const { api, router, i18n } = await start('/combats');
    await i18n.changeLanguage('ru');
    await go(router, '/settings');
    expect(i18n.language).toBe('ru');
    await api.auth.signOut();
    await go(router, '/auth/sign-in');
    expect(router.state.location.pathname).toBe('/auth/sign-in');
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('restores the browser language when a player leaves for a system page', async () => {
    const { router, i18n } = await start(`/combats/${COMBAT_ID}/play?t=token-1`, false);
    await i18n.changeLanguage('ja');
    await go(router, '/missing');
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('keeps the account language on a system page while a session is cached', async () => {
    const { router, i18n } = await start('/combats');
    expect(i18n.language).toBe(DM_LANGUAGE);
    await go(router, '/missing');
    expect(i18n.language).toBe(DM_LANGUAGE);
  });

  it('shows the account language on a system page loaded fresh by a signed-in DM', async () => {
    const { router, i18n } = await start('/missing');
    expect(router.state.location.pathname).toBe('/missing');
    expect(i18n.language).toBe(DM_LANGUAGE);
  });

  it('leaves the language of DM and player routes to their pages', async () => {
    const { router, i18n } = await start('/combats');
    await i18n.changeLanguage('ru');
    await go(router, `/combats/${COMBAT_ID}/play?t=token-1`);
    expect(i18n.language).toBe('ru');
    await go(router, '/library');
    expect(i18n.language).toBe('ru');
  });

  it('shows a DM route entered from a player route in the DM language from the first frame', async () => {
    const { router, i18n } = await start(`/combats/${COMBAT_ID}/play?t=token-1`);
    await i18n.changeLanguage('ja');
    const applied: string[] = [];
    const onChange = (language: string) => applied.push(language);
    i18n.on('languageChanged', onChange);
    cleanups.push(() => i18n.off('languageChanged', onChange));
    const firstFrames = recordDmFirstFrames(router, i18n);
    await go(router, '/combats');
    await i18n.changeLanguage('ja');
    await go(router, `/combats/${COMBAT_ID}/play?t=token-1`);
    await go(router, `/combats/${COMBAT_ID}`);
    expect(firstFrames).toEqual([DM_LANGUAGE, DM_LANGUAGE]);
    expect(applied).not.toContain(BROWSER_LOCALE);
  });

  it('shows a DM route entered from sign-in in the DM language from the first frame', async () => {
    const { api, queryClient, router, i18n } = await start('/auth/sign-in', false);
    expect(i18n.language).toBe(BROWSER_LOCALE);
    const firstFrames = recordDmFirstFrames(router, i18n);
    await api.auth.signIn({ email: DM.email, password: DM.password });
    queryClient.clear();
    await go(router, '/combats');
    expect(router.state.location.pathname).toBe('/combats');
    expect(firstFrames).toEqual([DM_LANGUAGE]);
  });

  it('shows a DM route entered from a system page in the DM language from the first frame', async () => {
    const { router, i18n } = await start('/missing');
    await i18n.changeLanguage(BROWSER_LOCALE);
    const firstFrames = recordDmFirstFrames(router, i18n);
    await go(router, '/library');
    expect(firstFrames).toEqual([DM_LANGUAGE]);
  });

  it('applies the DM language once a session that failed on entry arrives', async () => {
    const { queryClient, router, i18n } = await start('/combats', true, failSessionOnce);
    expect(router.state.location.pathname).toBe('/combats');
    expect(i18n.language).toBe(BROWSER_LOCALE);
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await vi.waitFor(() => expect(i18n.language).toBe(DM_LANGUAGE));
  });

  it('applies a changed session language on a DM page and ignores a repeated one', async () => {
    const { api, queryClient, i18n } = await start('/combats');
    expect(i18n.language).toBe(DM_LANGUAGE);
    await i18n.changeLanguage('ja');
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(i18n.language).toBe('ja');
    await api.settings.update({ language: 'fr' });
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await vi.waitFor(() => expect(i18n.language).toBe('fr'));
  });

  it('applies a changed session language only after a Settings save settles', async () => {
    const { api, queryClient, i18n } = await start('/combats');
    const actions = settingsActions(
      api,
      { queryClient, show: () => 'toast', t: ((key: string) => key) as never },
      { current: () => 'ru', apply: () => undefined, store: () => undefined },
    );
    api.holdNextExchange();
    const saving = actions.update({ language: 'es' });
    await tick();
    expect(queryClient.isMutating({ mutationKey: ['settings'] })).toBe(1);
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(i18n.language).toBe(DM_LANGUAGE);
    api.releaseReplies();
    await saving;
    await vi.waitFor(() => expect(i18n.language).toBe('es'));
  });

  it('leaves the language alone when a late session arrives after the DM route is left', async () => {
    const { queryClient, router, i18n } = await start('/combats', true, failSessionOnce);
    await go(router, `/combats/${COMBAT_ID}/play?t=token-1`);
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('keeps the browser language on the error page when a session that failed on entry arrives', async () => {
    const { queryClient, router, i18n } = await start('/failing', true, failSessionOnce, [
      failingDmPage,
    ]);
    expect(router.state.errors).not.toBeNull();
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('keeps the browser language on the root error page when a session that failed on entry arrives', async () => {
    const { queryClient, router, i18n } = await start('/combats', true, failSessionOnce);
    const errorPage = router.routes[0]?.errorElement as ReactElement<{ onShow?: () => void }>;
    expect(errorPage.props.onShow).toBeTypeOf('function');
    errorPage.props.onShow?.();
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(router.state.errors).toBeNull();
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('stops the late-session follower in the loader of every top-level page outside DM', async () => {
    const { router: probe } = await start('/combats');
    const pageIds = pagesOutsideDm(probe.routes[0]?.children ?? [])
      .map(({ id }) => id)
      .filter((id) => id !== 'not-found');
    expect(pageIds.length).toBeGreaterThan(0);
    for (const pageId of pageIds) {
      const { queryClient, router, i18n } = await start('/combats', true, failSessionOnce);
      const loader = pagesOutsideDm(router.routes[0]?.children ?? []).find(
        ({ id }) => id === pageId,
      )?.loader;
      expect(typeof loader, pageId).toBe('function');
      if (typeof loader !== 'function') continue;
      await (async () => loader(loaderArgs))().catch(() => undefined);
      await queryClient.refetchQueries({ queryKey: ['session'] });
      await tick();
      expect(router.state.location.pathname).toBe('/combats');
      expect(i18n.language, pageId).toBe(BROWSER_LOCALE);
    }
  });

  it.each([true, false])('opens About in the URL language, signed in: %s', async (signedIn) => {
    const { router, i18n } = await start('/ja/about', signedIn);
    expect(router.state.location.pathname).toBe('/ja/about');
    expect(i18n.language).toBe('ja');
  });

  it.each(['/', '/about'])('opens %s in Russian', async (path) => {
    const { router, i18n } = await start(path, false);
    expect(router.state.location.pathname).toBe(path);
    expect(i18n.language).toBe('ru');
  });

  it('opens a landing in the URL language', async () => {
    const { router, i18n } = await start('/fr/', false);
    expect(router.state.location.pathname).toBe('/fr/');
    expect(i18n.language).toBe('fr');
  });

  it('takes the locale of the last public page as the tab locale', async () => {
    const { router, i18n } = await start('/fr/about', false);
    await go(router, '/auth/sign-in');
    expect(i18n.language).toBe('fr');
    await go(router, '/home');
    expect(router.state.location.pathname).toBe('/fr/');
    expect(i18n.language).toBe('fr');
  });

  it('keeps the URL language for a signed-in DM and leaves it for DM pages', async () => {
    const { router, i18n } = await start('/de/about', true);
    expect(i18n.language).toBe('de');
    await go(router, '/combats');
    expect(i18n.language).toBe(DM_LANGUAGE);
  });

  it('leaves the language alone when a DM navigation is aborted', async () => {
    const { api, router, i18n } = await start(`/combats/${COMBAT_ID}/play?t=token-1`);
    const release = holdSession(api);
    const entering = router.navigate('/combats');
    await tick();
    await go(router, `/combats/${COMBAT_ID}/play?t=token-2`);
    release();
    await entering;
    await tick();
    expect(router.state.location.pathname).toBe(`/combats/${COMBAT_ID}/play`);
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it.each([true, false])('on a browser-locale page with a session %s', (hasSession) => {
    const state: LocaleRouterState = {
      matches: [{ route: { id: 'not-found' } }],
      errors: null,
      navigation: { state: 'idle' },
    };
    const router: LocaleRouter = { state, subscribe: () => () => undefined };
    const changed: string[] = [];
    const i18n = {
      language: 'ja',
      changeLanguage: async (next: string) => {
        changed.push(next);
      },
    };
    const stop = watchRouteLocale(
      router,
      i18n,
      () => 'de',
      undefined,
      () => hasSession,
    );
    stop();
    expect(changed).toEqual(hasSession ? [] : ['de']);
  });

  it('stops the late-session follower in the not-found loader', async () => {
    const { queryClient, router, i18n } = await start('/combats', true, failSessionOnce);
    const loader = router.routes[0]?.children?.find(({ id }) => id === 'not-found')?.loader;
    expect(typeof loader).toBe('function');
    if (typeof loader !== 'function') return;
    const controller = new AbortController();
    controller.abort();
    const args = {
      ...loaderArgs,
      request: new Request('http://localhost/missing', { signal: controller.signal }),
    } as LoaderFunctionArgs;
    await (async () => loader(args))();
    await queryClient.refetchQueries({ queryKey: ['session'] });
    await tick();
    expect(router.state.location.pathname).toBe('/combats');
    expect(i18n.language).toBe(BROWSER_LOCALE);
  });

  it('stops after the cleanup', async () => {
    const { router, i18n } = await start('/combats');
    cleanups.shift()?.();
    await i18n.changeLanguage('ru');
    await go(router, '/missing');
    expect(i18n.language).toBe('ru');
  });
});
