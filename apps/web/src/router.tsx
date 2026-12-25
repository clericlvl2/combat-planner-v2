import { LOCALES, ROOT_LOCALE, publicPath } from '@combat-planner/api/client';
import type { ApiClient, Locale, PublicPage, Session } from '@combat-planner/api/client';
import { Landing } from '@combat-planner/ui';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { createBrowserRouter, redirect, replace } from 'react-router';
import type {
  DataRouter,
  HydrationState,
  LoaderFunctionArgs,
  RouteObject,
  RouterNavigateOptions,
  To,
} from 'react-router';
import type { CombatRouteData } from './pages/combat.tsx';
import type { PlayerRouteData } from './pages/player.tsx';
import { RouteError } from './routeError.tsx';
import { showsDmPage } from './routeLocale.ts';
import type { LanguageSwitch, LocaleRouterState } from './routeLocale.ts';

export const SIGN_IN_PATH = '/auth/sign-in';
export const HOME_PATH = '/combats';

const SESSION_KEY = ['session'] as const;
const SETTINGS_KEY = ['settings'] as const;

export interface AboutLinks {
  version: string;
  sourceUrl: string;
}

export interface AppRouteOptions {
  api: ApiClient;
  queryClient: QueryClient;
  about: AboutLinks;
  language: Promise<LanguageSwitch>;
  reportError: (error: unknown) => void;
  guestLocale: () => Locale;
  guestAtBoot?: boolean;
  suggestedLocale?: () => Locale | null;
}

export const guestBoot = (locale: Locale): HydrationState => ({
  loaderData: { [`home-${locale}`]: null },
});

export type RouterStateGetter = () => { state: LocaleRouterState };

const unreachable = (): undefined => undefined;

const page =
  <M,>(load: () => Promise<M>, render: (module: M) => ReactElement) =>
  async (): Promise<ReactElement> =>
    render(await load());

const dm = () => import('./pages/dm.tsx');
const auth = () => import('./pages/auth.ts');

export function createRoutes(
  { api, queryClient, about, language, reportError, guestLocale, suggestedLocale }: AppRouteOptions,
  router: RouterStateGetter,
): RouteObject[] {
  const cachedSession = (): Promise<Session | null | undefined> =>
    queryClient
      .ensureQueryData({ queryKey: SESSION_KEY, queryFn: () => api.auth.session() })
      .catch(unreachable);

  const freshSession = (): Promise<Session | null | undefined> =>
    queryClient
      .fetchQuery({ queryKey: SESSION_KEY, queryFn: () => api.auth.session(), staleTime: 0 })
      .catch(unreachable);

  const applySessionLanguage = async (session: Session) => {
    const i18n = await language;
    if (i18n.language !== session.language) await i18n.changeLanguage(session.language);
  };

  let stopFollowing = (): void => undefined;

  const leaveDm = () => {
    stopFollowing();
    stopFollowing = () => undefined;
  };

  const followSessionLanguage = (initial: string | undefined) => {
    let applied = initial;
    stopFollowing = queryClient.getQueryCache().subscribe(() => {
      const session = queryClient.getQueryData<Session | null>(SESSION_KEY);
      if (!session || !showsDmPage(router().state)) return;
      if (queryClient.isMutating({ mutationKey: SETTINGS_KEY }) > 0 || session.language === applied)
        return;
      applied = session.language;
      void applySessionLanguage(session);
    });
  };

  const requireSession = async ({ request }: LoaderFunctionArgs) => {
    leaveDm();
    const session = await cachedSession();
    if (request.signal.aborted) return null;
    if (session === null) throw redirect(SIGN_IN_PATH);
    if (session === undefined) {
      followSessionLanguage(undefined);
      return null;
    }
    const i18n = await language;
    if (request.signal.aborted) return null;
    if (i18n.language !== session.language) await i18n.changeLanguage(session.language);
    if (request.signal.aborted) return null;
    followSessionLanguage(session.language);
    return null;
  };

  const readSession = async () => {
    leaveDm();
    await cachedSession();
    return null;
  };

  const requireGuest = async () => {
    leaveDm();
    if (await freshSession()) throw redirect(HOME_PATH);
    return null;
  };

  const dispatchHome = async () => {
    leaveDm();
    if (await freshSession()) throw redirect(HOME_PATH);
    throw redirect(publicPath(guestLocale(), 'landing'));
  };

  const notFound = async ({ request }: LoaderFunctionArgs) => {
    leaveDm();
    const session = await cachedSession();
    if (request.signal.aborted || !session) return null;
    await applySessionLanguage(session);
    return null;
  };

  const combatData = ({ params }: LoaderFunctionArgs): CombatRouteData => ({
    combatId: params.id ?? '',
  });

  const playerData = ({ params, request }: LoaderFunctionArgs): PlayerRouteData => {
    leaveDm();
    return {
      combatId: params.id ?? '',
      token: new URL(request.url).searchParams.get('t') || null,
    };
  };

  const localeRoute = (lang: Locale): RouteObject => ({
    id: `locale-${lang}`,
    ...(lang === ROOT_LOCALE ? {} : { path: lang, caseSensitive: true }),
    handle: { locale: lang },
    children: [
      {
        id: `home-${lang}`,
        index: true,
        loader: requireGuest,
        element: <Landing sourceUrl={about.sourceUrl} suggestedLocale={suggestedLocale} />,
      },
      {
        id: `about-${lang}`,
        path: 'about',
        loader: readSession,
        lazy: {
          element: page(
            () => import('./pages/about.tsx'),
            ({ AboutPage }) => <AboutPage {...about} />,
          ),
        },
      },
    ],
  });

  const retired = (to: PublicPage) => () => {
    leaveDm();
    throw replace(publicPath(ROOT_LOCALE, to));
  };

  return [
    {
      id: 'root',
      path: '/',
      errorElement: <RouteError onShow={leaveDm} onReport={reportError} />,
      HydrateFallback: () => null,
      children: [
        { id: 'home', path: 'home', loader: dispatchHome },
        ...LOCALES.map(localeRoute),
        {
          id: 'retired-landing',
          path: ROOT_LOCALE,
          caseSensitive: true,
          loader: retired('landing'),
        },
        {
          id: 'retired-about',
          path: `${ROOT_LOCALE}/about`,
          caseSensitive: true,
          loader: retired('about'),
        },
        {
          id: 'dm',
          loader: requireSession,
          lazy: { element: page(dm, ({ DmPages }) => <DmPages />) },
          children: [
            {
              id: 'combats',
              path: 'combats',
              lazy: { element: page(dm, ({ CombatList }) => <CombatList />) },
            },
            {
              id: 'combat',
              path: 'combats/:id',
              loader: combatData,
              lazy: {
                element: page(
                  () => import('./pages/combat.tsx'),
                  ({ CombatPage }) => <CombatPage />,
                ),
              },
            },
            {
              id: 'library',
              path: 'library',
              lazy: { element: page(dm, ({ Library }) => <Library />) },
            },
            {
              id: 'settings',
              path: 'settings',
              lazy: { element: page(dm, ({ Settings }) => <Settings />) },
            },
            {
              id: 'account',
              path: 'account',
              lazy: { element: page(dm, ({ Account }) => <Account />) },
            },
          ],
        },
        {
          id: 'play',
          path: 'combats/:id/play',
          loader: playerData,
          lazy: {
            element: page(
              () => import('./pages/player.tsx'),
              ({ PlayerPage }) => <PlayerPage />,
            ),
          },
        },
        {
          id: 'auth',
          loader: requireGuest,
          children: [
            {
              id: 'sign-in',
              path: 'auth/sign-in',
              lazy: { element: page(auth, ({ SignIn }) => <SignIn />) },
            },
            {
              id: 'sign-up',
              path: 'auth/sign-up',
              lazy: { element: page(auth, ({ SignUp }) => <SignUp />) },
            },
          ],
        },
        {
          id: 'not-found',
          path: '*',
          loader: notFound,
          lazy: {
            element: page(
              () => import('./pages/notFound.tsx'),
              ({ NotFoundPage }) => <NotFoundPage />,
            ),
          },
        },
      ],
    },
  ];
}

export function createAppRouter(options: AppRouteOptions): DataRouter {
  const router: DataRouter = createBrowserRouter(
    createRoutes(options, () => router),
    {
      hydrationData: options.guestAtBoot ? guestBoot(options.guestLocale()) : undefined,
    },
  );
  return withViewTransitions(router);
}

export function withViewTransitions(router: DataRouter): DataRouter {
  const navigate = router.navigate.bind(router);
  router.navigate = ((to: To | null | number, opts?: RouterNavigateOptions) =>
    typeof to === 'number'
      ? navigate(to)
      : navigate(to, {
          ...opts,
          viewTransition: opts?.viewTransition ?? true,
        })) as DataRouter['navigate'];
  return router;
}
