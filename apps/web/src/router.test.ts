import {
  Account,
  CombatList,
  FakeApiClient,
  Landing,
  Library,
  Settings,
  SignIn,
  SignUp,
  createI18n,
  createQueryClient,
  scenario,
} from '@combat-planner/ui';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { RouterProvider, createMemoryRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { AboutPage } from './pages/about.tsx';
import { CombatPage } from './pages/combat.tsx';
import { DmPages } from './pages/dm.tsx';
import { NotFoundPage } from './pages/notFound.tsx';
import { PlayerPage } from './pages/player.tsx';
import { RouteError } from './routeError.tsx';
import { AppProviders } from './providers.tsx';
import { createRoutes, guestBoot, withViewTransitions } from './router.tsx';

const COMBAT_ID = '01JA0000000000000000000001';
const about = {
  version: '2.0.0',
  sourceUrl: 'https://example.com/source',
};

const reportError = (): void => undefined;
const guestLocale = () => 'en' as const;

type MemoryRouter = ReturnType<typeof createMemoryRouter>;

const routers: MemoryRouter[] = [];

afterEach(() => {
  for (const router of routers.splice(0)) router.dispose();
});

const throwing: RouteObject = {
  id: 'throwing',
  path: 'throwing',
  loader: () => {
    throw new Error('route failed');
  },
};

async function open(
  path: string,
  signedIn: boolean,
  extraRoutes: RouteObject[] = [],
): Promise<MemoryRouter> {
  const api = new FakeApiClient({ scenario: signedIn ? scenario() : scenario({ session: null }) });
  const routes = createRoutes(
    {
      api,
      queryClient: createQueryClient(),
      about,
      language: Promise.resolve(createI18n('en')),
      reportError,
      guestLocale,
    },
    () => router,
  );
  routes[0]?.children?.unshift(...extraRoutes);
  const router: MemoryRouter = createMemoryRouter(routes, { initialEntries: [path] });
  routers.push(router);
  await new Promise<void>((resolve) => {
    const settled = () => router.state.initialized && router.state.navigation.state === 'idle';
    if (settled()) {
      resolve();
      return;
    }
    const unsubscribe = router.subscribe(() => {
      if (!settled()) return;
      unsubscribe();
      resolve();
    });
  });
  return router;
}

const render = (router: MemoryRouter): string =>
  renderToString(
    createElement(AppProviders, {
      api: new FakeApiClient({ scenario: scenario() }),
      queryClient: createQueryClient(),
      locale: 'en',
      children: createElement(RouterProvider, { router }),
    }),
  );

const leaf = (router: MemoryRouter) => {
  const match = router.state.matches.at(-1);
  if (!match) throw new Error(`no match for ${router.state.location.pathname}`);
  return match;
};

const leafElement = (router: MemoryRouter): ReactElement =>
  leaf(router).route.element as ReactElement;

const routeIds = (router: MemoryRouter): string[] =>
  router.state.matches.map((match) => match.route.id);

describe('router', () => {
  it('redirects / to /combats', async () => {
    const router = await open('/', true);
    expect(router.state.location.pathname).toBe('/combats');
    expect(leafElement(router).type).toBe(CombatList);
  });

  it.each([
    ['/combats', 'combats', CombatList],
    ['/library', 'library', Library],
    ['/settings', 'settings', Settings],
    ['/account', 'account', Account],
  ])('renders the DM page %s behind the session guard', async (path, id, screen) => {
    const router = await open(path, true);
    expect(router.state.location.pathname).toBe(path);
    expect(routeIds(router)).toEqual(['root', 'dm', id]);
    expect(leafElement(router).type).toBe(screen);
    expect(router.state.matches[1]?.route.element).toMatchObject({ type: DmPages });
  });

  it('renders the Russian landing at /', async () => {
    const router = await open('/', false);
    expect(router.state.location.pathname).toBe('/');
    expect(routeIds(router)).toEqual(['root', 'locale-ru', 'home-ru']);
    expect(router.state.matches[1]?.route.handle).toEqual({ locale: 'ru' });
  });

  it.each([
    ['/ru', '/', 'home-ru'],
    ['/ru/', '/', 'home-ru'],
    ['/ru/about', '/about', 'about-ru'],
  ])('sends the retired %s to %s', async (path, target, id) => {
    const router = await open(path, false);
    expect(router.state.location.pathname).toBe(target);
    expect(routeIds(router)).toEqual(['root', 'locale-ru', id]);
  });

  it('sends /home of a signed-in user to /combats', async () => {
    const router = await open('/home', true);
    expect(router.state.location.pathname).toBe('/combats');
  });

  it('sends /home without a session to the landing of the tab locale', async () => {
    const router = await open('/home', false);
    expect(router.state.location.pathname).toBe('/en/');
    expect(routeIds(router)).toEqual(['root', 'locale-en', 'home-en']);
    expect(leafElement(router).type).toBe(Landing);
    expect(leafElement(router).props).toEqual({ sourceUrl: about.sourceUrl });
    const html = render(router);
    expect(html).toContain('A combat tracker for 13th Age');
    expect(html).toContain('href="/auth/sign-up"');
    expect(html).toContain('href="/auth/sign-in"');
    expect(html).toContain('href="/en/about"');
  });

  it('renders the landing of each locale route with its handle', async () => {
    const router = await open('/de/', false);
    expect(router.state.location.pathname).toBe('/de/');
    expect(routeIds(router)).toEqual(['root', 'locale-de', 'home-de']);
    expect(router.state.matches[1]?.route.handle).toEqual({ locale: 'de' });
  });

  it('sends a signed-in user from a landing to /combats', async () => {
    const router = await open('/de/', true);
    expect(router.state.location.pathname).toBe('/combats');
  });

  it('renders the landing at once when the page boots as a guest', async () => {
    const api = new FakeApiClient({ scenario: scenario() });
    const routes = createRoutes(
      {
        api,
        queryClient: createQueryClient(),
        about,
        language: Promise.resolve(createI18n('en')),
        reportError,
        guestLocale,
        guestAtBoot: true,
      },
      () => router,
    );
    const router: MemoryRouter = createMemoryRouter(routes, {
      initialEntries: ['/en/'],
      hydrationData: guestBoot('en'),
    });
    routers.push(router);
    expect(router.state.initialized).toBe(true);
    expect(routeIds(router)).toEqual(['root', 'locale-en', 'home-en']);
    expect(leafElement(router).type).toBe(Landing);
    expect(render(router)).toContain('A combat tracker for 13th Age');
    expect(api.calls.map(({ method }) => method)).not.toContain('auth.session');
    await router.navigate('/about');
    expect(routeIds(router)).toEqual(['root', 'locale-ru', 'about-ru']);
    await router.navigate('/home');
    expect(router.state.location.pathname).toBe('/combats');
    expect(leafElement(router).type).toBe(CombatList);
  });

  it('loads a screen on demand when the guest navigates to it', async () => {
    const routes = createRoutes(
      {
        api: new FakeApiClient({ scenario: scenario({ session: null }) }),
        queryClient: createQueryClient(),
        about,
        language: Promise.resolve(createI18n('en')),
        reportError,
        guestLocale,
        guestAtBoot: true,
      },
      () => router,
    );
    const router: MemoryRouter = createMemoryRouter(routes, {
      initialEntries: ['/en/'],
      hydrationData: guestBoot('en'),
    });
    routers.push(router);
    const signInRoute = () =>
      router.routes[0]?.children?.find(({ id }) => id === 'auth')?.children?.[0];
    expect(signInRoute()?.element).toBeUndefined();
    await router.navigate('/auth/sign-in');
    expect(routeIds(router)).toEqual(['root', 'auth', 'sign-in']);
    expect(leafElement(router).type).toBe(SignIn);
    expect(render(router)).toContain('Sign in');
  });

  it.each([true, false])('renders About with the build values, signed in: %s', async (signedIn) => {
    const router = await open('/en/about', signedIn);
    expect(router.state.location.pathname).toBe('/en/about');
    expect(routeIds(router)).toEqual(['root', 'locale-en', 'about-en']);
    expect(leafElement(router).type).toBe(AboutPage);
    expect(leafElement(router).props).toEqual(about);
  });

  it.each([true, false])('renders the Russian About at /about, signed in: %s', async (signedIn) => {
    const router = await open('/about', signedIn);
    expect(router.state.location.pathname).toBe('/about');
    expect(routeIds(router)).toEqual(['root', 'locale-ru', 'about-ru']);
    expect(leafElement(router).type).toBe(AboutPage);
  });

  it('passes the route param to the combat screen as combatId', async () => {
    const router = await open(`/combats/${COMBAT_ID}`, true);
    expect(routeIds(router)).toEqual(['root', 'dm', 'combat']);
    expect(leafElement(router).type).toBe(CombatPage);
    expect(router.state.loaderData.combat).toEqual({ combatId: COMBAT_ID });
  });

  it.each(['/combats', `/combats/${COMBAT_ID}`, '/library', '/settings', '/account'])(
    'sends %s to sign-in without a session',
    async (path) => {
      const router = await open(path, false);
      expect(router.state.location.pathname).toBe('/auth/sign-in');
      expect(leafElement(router).type).toBe(SignIn);
    },
  );

  it.each([
    ['/auth/sign-in', 'sign-in', SignIn],
    ['/auth/sign-up', 'sign-up', SignUp],
  ])('renders %s without a session', async (path, id, screen) => {
    const router = await open(path, false);
    expect(router.state.location.pathname).toBe(path);
    expect(routeIds(router)).toEqual(['root', 'auth', id]);
    expect(leafElement(router).type).toBe(screen);
  });

  it.each(['/auth/sign-in', '/auth/sign-up'])(
    'sends a signed-in user from %s to /combats',
    async (path) => {
      const router = await open(path, true);
      expect(router.state.location.pathname).toBe('/combats');
      expect(leafElement(router).type).toBe(CombatList);
    },
  );

  it.each([true, false])(
    'opens the player view with the token, signed in: %s',
    async (signedIn) => {
      const router = await open(`/combats/${COMBAT_ID}/play?t=token-1`, signedIn);
      expect(router.state.location.pathname).toBe(`/combats/${COMBAT_ID}/play`);
      expect(routeIds(router)).toEqual(['root', 'play']);
      expect(leafElement(router).type).toBe(PlayerPage);
      expect(router.state.loaderData.play).toEqual({
        combatId: COMBAT_ID,
        token: 'token-1',
      });
    },
  );

  it('opens the player route without a token as a link without a token', async () => {
    const router = await open(`/combats/${COMBAT_ID}/play`, false);
    expect(router.state.loaderData.play).toMatchObject({ token: null });
  });

  it.each([
    '/missing',
    '/auth',
    '/auth/callback/github',
    `/combats/${COMBAT_ID}/play/extra`,
    '/xx/about',
    '/en/missing',
  ])('renders NotFound for %s', async (path) => {
    const router = await open(path, false);
    expect(router.state.location.pathname).toBe(path);
    expect(routeIds(router)).toEqual(['root', 'not-found']);
    expect(leafElement(router).type).toBe(NotFoundPage);
  });

  it('renders NotFound with Go home as its only button', async () => {
    const html = render(await open('/missing', false));
    expect(html).toContain('Page not found');
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('>Go home<');
  });

  it('renders RouteError as UnexpectedError when a route throws', async () => {
    const router = await open('/throwing', true, [throwing]);
    expect(router.state.errors).toEqual({ root: new Error('route failed') });
    const html = render(router);
    expect(html).toContain('data-system-screen');
    expect(html).toContain('Something went wrong');
    expect(html).toContain('Reload the page. Your last saved changes are safe.');
    expect(html).toContain('>Reload<');
    expect(html).toContain('>Go home<');
  });

  it('shows RouteError as the root error page and hands it callbacks for show and report', async () => {
    const router = await open('/combats', true);
    const element = router.routes[0]?.errorElement as ReactElement<{
      onShow: unknown;
      onReport: unknown;
    }>;
    expect(element.type).toBe(RouteError);
    expect(element.props.onShow).toBeTypeOf('function');
    expect(element.props.onReport).toBe(reportError);
  });
});

describe('withViewTransitions', () => {
  const transitionsOf = async (navigate: (router: MemoryRouter) => Promise<void>) => {
    const router = withViewTransitions(
      createMemoryRouter([
        { path: '/', element: null },
        { path: '/a', element: null },
        { path: '/b', element: null },
      ]),
    );
    routers.push(router);
    router.initialize();
    const transitions: boolean[] = [];
    router.subscribe((_state, { viewTransitionOpts }) => {
      transitions.push(viewTransitionOpts !== undefined);
    });
    await navigate(router);
    return transitions;
  };

  it('asks for a view transition on every navigation by path', async () => {
    const transitions = await transitionsOf(async (router) => {
      await router.navigate('/a');
      await router.navigate('/b', { replace: true, viewTransition: undefined });
    });
    expect(transitions).toEqual([true, true]);
  });

  it('keeps an explicit opt-out', async () => {
    const transitions = await transitionsOf((router) =>
      router.navigate('/a', { viewTransition: false }),
    );
    expect(transitions).toEqual([false]);
  });
});
