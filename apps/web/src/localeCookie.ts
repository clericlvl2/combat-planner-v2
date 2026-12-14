import { LOCALE_COOKIE, isLocale } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { LOCALE_STORAGE_KEY } from '@combat-planner/ui';
import type { PlayerKeyStorage } from './playerId.ts';

const COOKIE_MAX_AGE_SECONDS = 31_536_000;

export interface CookieJar {
  cookie: string;
}

export interface LocationLike {
  protocol: string;
}

export function readLocaleCookie(jar: CookieJar): Locale | null {
  for (const part of jar.cookie.split(';')) {
    const [name, value] = part.split('=').map((piece) => piece.trim());
    if (name === LOCALE_COOKIE && isLocale(value)) return value;
  }
  return null;
}

export const hasLocaleCookie = (jar: CookieJar): boolean => readLocaleCookie(jar) !== null;

export function writeLocaleCookie(jar: CookieJar, location: LocationLike, locale: Locale): void {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  jar.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

export function localeCookieStorage(
  storage: PlayerKeyStorage,
  jar: CookieJar,
  location: LocationLike,
  onStore: (locale: Locale) => void = () => undefined,
): PlayerKeyStorage {
  return {
    getItem: (key) => storage.getItem(key),
    removeItem: (key) => storage.removeItem(key),
    setItem: (key, value) => {
      if (key === LOCALE_STORAGE_KEY && isLocale(value)) {
        writeLocaleCookie(jar, location, value);
        onStore(value);
      }
      storage.setItem(key, value);
    },
  };
}
