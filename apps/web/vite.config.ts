import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { ROOT_LOCALE, isLocale, localeFromCookie, publicPath } from '@combat-planner/api/client';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';
import type { Plugin } from 'vite-plus';

const API_ORIGIN = 'http://localhost:3000';

const markGuest = (html: string): string => html.replace(/<html\b/i, '<html data-boot="guest"');

const signedIn = async (cookie: string | undefined): Promise<boolean> => {
  try {
    const response = await fetch(`${API_ORIGIN}/api/auth/get-session`, {
      headers: cookie ? { cookie } : {},
    });
    if (!response.ok) return false;
    return (await response.json()) !== null;
  } catch {
    return false;
  }
};

const retiredPaths = new Map([
  [`/${ROOT_LOCALE}`, '/'],
  [`/${ROOT_LOCALE}/`, '/'],
  [`/${ROOT_LOCALE}/about`, '/about'],
  [`/${ROOT_LOCALE}/about/`, '/about'],
  ['/about/', '/about'],
]);

const redirect = (res: ServerResponse, status: 301 | 302, location: string): void => {
  res.statusCode = status;
  res.setHeader('Location', location);
  res.end();
};

const guestBoot = (): Plugin => ({
  name: 'guest-boot',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = req.url ?? '';
      const pathname = url.split('?')[0] ?? '';
      const segment = pathname.split('/')[1] ?? '';
      const isRoot = pathname === '/';
      const isAbout = pathname === '/about';
      const isLocaleHome =
        isLocale(segment) && (pathname === `/${segment}` || pathname === `/${segment}/`);
      const retired = retiredPaths.get(pathname);
      if (req.method !== 'GET' || !(isRoot || isAbout || isLocaleHome || retired)) {
        next();
        return;
      }
      const { search } = new URL(url, 'http://dev');
      if (retired) {
        res.setHeader('Cache-Control', 'no-cache');
        redirect(res, 301, `${retired}${search}`);
        return;
      }
      try {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Vary', 'Cookie');
        const chosen = localeFromCookie(req.headers.cookie);
        const other = chosen === ROOT_LOCALE ? null : chosen;
        if (isAbout) {
          if (other && !(await signedIn(req.headers.cookie))) {
            redirect(res, 302, `${publicPath(other, 'about')}${search}`);
            return;
          }
          next();
          return;
        }
        if (await signedIn(req.headers.cookie)) {
          redirect(res, 302, isRoot ? `/combats${search}` : '/combats');
          return;
        }
        if (isRoot && other) {
          redirect(res, 302, `${publicPath(other, 'landing')}${search}`);
          return;
        }
        const html = await readFile(path.join(server.config.root, 'index.html'), 'utf8');
        const page = markGuest(await server.transformIndexHtml(url, html));
        res.setHeader('Content-Type', 'text/html; charset=UTF-8');
        res.end(page);
      } catch (error) {
        next(error);
      }
    });
  },
});

export default defineConfig({
  fmt: { ignorePatterns: ['**/dist-ssr/**'] },
  lint: { ignorePatterns: ['**/dist-ssr/**'] },
  plugins: [react(), guestBoot()],
  build: { manifest: true },
  envDir: '../..',
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(process.env.VITE_APP_VERSION || 'dev'),
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API_ORIGIN, changeOrigin: false },
    },
  },
});
