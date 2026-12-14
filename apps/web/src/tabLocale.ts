import type { Locale } from '@combat-planner/api/client';

export interface TabLocaleOptions {
  initial: Locale;
  fallback: () => Locale;
  hasSession: () => boolean;
}

export interface TabLocale {
  current: () => Locale;
  remember: (locale: Locale) => void;
  choose: (locale: Locale) => void;
  sessionStarted: () => void;
  sessionEnded: () => void;
}

export function createTabLocale({ initial, fallback, hasSession }: TabLocaleOptions): TabLocale {
  let tab = initial;
  return {
    current: () => tab,
    remember: (locale) => {
      if (hasSession()) return;
      tab = locale;
    },
    choose: (locale) => {
      tab = locale;
    },
    sessionStarted: () => {
      tab = fallback();
    },
    sessionEnded: () => {
      tab = fallback();
    },
  };
}

export interface SessionCache {
  subscribe(listener: () => void): () => void;
}

export function watchSession(
  cache: SessionCache,
  read: () => unknown,
  { onStart, onEnd }: { onStart: () => void; onEnd: () => void },
): () => void {
  let had = Boolean(read());
  return cache.subscribe(() => {
    const has = Boolean(read());
    if (has && !had) onStart();
    if (!has && had) onEnd();
    had = has;
  });
}
