import '@mantine/core/styles.layer.css';
import '@fontsource/unbounded/600.css';
import '@fontsource/unbounded/700.css';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/600.css';
import '@fontsource/rubik/700.css';
import '@fontsource/noto-sans-jp/400.css';
import '@fontsource/noto-sans-jp/500.css';
import '@fontsource/noto-sans-jp/700.css';
import './root.css';
import { browserLocale, isLocale } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { createHonoApiClient } from '@combat-planner/api/hono-client';
import {
  DesktopAside,
  createQueryClient,
  resetToursFromUrl,
  storeLocale,
  storedLocale,
} from '@combat-planner/ui';
import { StrictMode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { aboutLinks } from './about.ts';
import { createErrorReporter } from './errorReports.ts';
import { FollowHead } from './head.ts';
import {
  hasLocaleCookie,
  localeCookieStorage,
  readLocaleCookie,
  writeLocaleCookie,
} from './localeCookie.ts';
import { browserStorage, playerKeysOf } from './playerId.ts';
import { AppProviders } from './providers.tsx';
import { BindLanguage, RouteLocale, languageBridge } from './routeLocale.ts';
import { createAppRouter } from './router.tsx';
import { reloadOnStaleChunk } from './staleChunks.ts';
import { createTabLocale, watchSession } from './tabLocale.ts';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Element #root is missing');
const asideElement = document.getElementById('aside');

resetToursFromUrl(browserStorage, window.location, window.history);

const deviceLocale = (): Locale | null =>
  storedLocale(browserStorage) ?? readLocaleCookie(document);
const cookieLocale = readLocaleCookie(document);
if (storedLocale(browserStorage) === null && cookieLocale)
  storeLocale(browserStorage, cookieLocale);
const fallbackLocale = (): Locale => deviceLocale() ?? browserLocale(navigator.languages);
const urlSegment = window.location.pathname.split('/')[1];
const initialLocale: Locale = isLocale(urlSegment) ? urlSegment : fallbackLocale();
const hasSession = () => Boolean(queryClient.getQueryData(['session']));
const tab = createTabLocale({ initial: initialLocale, fallback: fallbackLocale, hasSession });
const currentLocale = tab.current;
const localeStorage = localeCookieStorage(browserStorage, document, window.location, tab.choose);
const chosenLocale = storedLocale(browserStorage);
if (chosenLocale && !hasLocaleCookie(document))
  writeLocaleCookie(document, window.location, chosenLocale);
const api = createHonoApiClient({ baseUrl: '/api', playerKeys: playerKeysOf(browserStorage) });
const errorReporter = createErrorReporter({
  send: (report) => api.reportError(report),
  version: import.meta.env.VITE_APP_VERSION,
  path: () => window.location.pathname,
});
errorReporter.listen(window);
reloadOnStaleChunk(window, {
  storage: window.sessionStorage,
  reload: () => window.location.reload(),
});
const queryClient = createQueryClient();
watchSession(queryClient.getQueryCache(), () => queryClient.getQueryData(['session']), {
  onStart: tab.sessionStarted,
  onEnd: tab.sessionEnded,
});
const { language, bind } = languageBridge();
const router = createAppRouter({
  api,
  queryClient,
  about: aboutLinks(import.meta.env),
  language,
  reportError: (error) => errorReporter.report(error),
  guestLocale: currentLocale,
  guestAtBoot: document.documentElement.dataset.boot === 'guest',
});

const app = (
  <StrictMode>
    <AppProviders
      api={api}
      queryClient={queryClient}
      locale={initialLocale}
      localeStorage={localeStorage}
      tourStorage={browserStorage}
    >
      <BindLanguage bind={bind} />
      <RouteLocale
        router={router}
        locale={currentLocale}
        remember={tab.remember}
        hasSession={hasSession}
      />
      <FollowHead router={router} />
      <RouterProvider router={router} />
      {asideElement && createPortal(<DesktopAside />, asideElement)}
    </AppProviders>
  </StrictMode>
);

const mount = () => createRoot(rootElement).render(app);

if (document.documentElement.dataset.prerendered === 'about' && !router.state.initialized) {
  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) return;
    unsubscribe();
    mount();
  });
} else {
  mount();
}
