import { isLocale } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/ui';
import { useEffect, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';

export const OWN_LOCALE_ROUTES: readonly string[] = ['dm', 'play'];

export interface LocaleRouterState {
  matches: readonly { route: { id: string; handle?: unknown } }[];
  errors: unknown;
  navigation: { state: string };
}

export interface LocaleRouter {
  state: LocaleRouterState;
  subscribe(subscriber: (state: LocaleRouterState) => void): () => void;
}

export interface LanguageSwitch {
  language: string;
  changeLanguage(language: string): Promise<unknown>;
}

function urlLocaleOf({ matches }: LocaleRouterState): Locale | null {
  for (const { route } of matches) {
    const { handle } = route;
    if (typeof handle !== 'object' || handle === null || !('locale' in handle)) continue;
    if (isLocale(handle.locale)) return handle.locale;
  }
  return null;
}

const usesBrowserLocale = ({ matches, errors }: LocaleRouterState): boolean =>
  errors !== null || !matches.some(({ route }) => OWN_LOCALE_ROUTES.includes(route.id));

export const showsDmPage = ({ matches, errors, navigation }: LocaleRouterState): boolean =>
  navigation.state === 'idle' && errors === null && matches.some(({ route }) => route.id === 'dm');

export function watchRouteLocale(
  router: LocaleRouter,
  i18n: LanguageSwitch,
  locale: () => Locale,
  remember: (locale: Locale) => void = () => undefined,
  hasSession: () => boolean = () => false,
): () => void {
  const apply = (state: LocaleRouterState) => {
    if (state.navigation.state !== 'idle') return;
    const fromUrl = state.errors === null ? urlLocaleOf(state) : null;
    if (fromUrl) {
      remember(fromUrl);
      if (i18n.language !== fromUrl) void i18n.changeLanguage(fromUrl);
      return;
    }
    if (!usesBrowserLocale(state) || hasSession()) return;
    const guest = locale();
    if (i18n.language !== guest) void i18n.changeLanguage(guest);
  };
  apply(router.state);
  return router.subscribe(apply);
}

export interface RouteLocaleProps {
  router: LocaleRouter;
  locale: () => Locale;
  remember?: (locale: Locale) => void;
  hasSession?: () => boolean;
}

export function RouteLocale({ router, locale, remember, hasSession }: RouteLocaleProps) {
  const { i18n } = useTranslation();
  useEffect(
    () => watchRouteLocale(router, i18n, locale, remember, hasSession),
    [router, i18n, locale, remember, hasSession],
  );
  return null;
}

export interface LanguageBridge {
  language: Promise<LanguageSwitch>;
  bind: (i18n: LanguageSwitch) => void;
}

export function languageBridge(): LanguageBridge {
  let bind: (i18n: LanguageSwitch) => void = () => undefined;
  const language = new Promise<LanguageSwitch>((resolve) => {
    bind = resolve;
  });
  return { language, bind };
}

export interface BindLanguageProps {
  bind: (i18n: LanguageSwitch) => void;
}

export function BindLanguage({ bind }: BindLanguageProps) {
  const { i18n } = useTranslation();
  useLayoutEffect(() => bind(i18n), [bind, i18n]);
  return null;
}
