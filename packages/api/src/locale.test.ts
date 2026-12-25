import { describe, expect, it } from 'vite-plus/test';
import {
  isLocale,
  localeFromCookie,
  localeFromPath,
  localeFromRequest,
  parseAcceptLanguage,
  publicPath,
} from './locale.ts';

describe('isLocale', () => {
  it('accepts the six locales only', () => {
    expect(['en', 'de', 'es', 'fr', 'ja', 'ru'].every(isLocale)).toBe(true);
    expect(isLocale('zh')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe('parseAcceptLanguage', () => {
  it('orders primary subtags by q-value and drops q=0', () => {
    expect(parseAcceptLanguage('en;q=0.5, DE-de, fr;q=0, ru;q=0.9')).toEqual(['de', 'ru', 'en']);
  });

  it('keeps the header order of equal q-values', () => {
    expect(parseAcceptLanguage('ja,ru,en')).toEqual(['ja', 'ru', 'en']);
  });

  it('returns nothing for a missing or empty header', () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage('')).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
  });
});

describe('localeFromRequest', () => {
  it('prefers the cookie', () => {
    expect(
      localeFromRequest({ cookieHeader: 'a=b; cp_locale=fr', acceptLanguage: 'de-DE,de;q=0.9' }),
    ).toBe('fr');
  });

  it('ignores a cookie outside the locales', () => {
    expect(localeFromRequest({ cookieHeader: 'cp_locale=zh', acceptLanguage: 'de' })).toBe('de');
  });

  it('takes the first supported language by q-value', () => {
    expect(localeFromRequest({ acceptLanguage: 'zh-CN,es;q=0.4,de;q=0.8' })).toBe('de');
  });

  it('skips q=0 entries', () => {
    expect(localeFromRequest({ acceptLanguage: 'de;q=0,fr;q=0.1' })).toBe('fr');
  });

  it('answers ru without a header or with an empty one', () => {
    expect(localeFromRequest({})).toBe('ru');
    expect(localeFromRequest({ acceptLanguage: '' })).toBe('ru');
  });

  it('answers en when no language is supported', () => {
    expect(localeFromRequest({ acceptLanguage: 'zh-CN' })).toBe('en');
  });
});

describe('publicPath', () => {
  it('keeps Russian at the root and prefixes the other languages', () => {
    expect(publicPath('ru', 'landing')).toBe('/');
    expect(publicPath('ru', 'about')).toBe('/about');
    expect(publicPath('de', 'landing')).toBe('/de/');
    expect(publicPath('de', 'about')).toBe('/de/about');
  });
});

describe('localeFromPath', () => {
  it('reads the language of a public path', () => {
    expect(localeFromPath('/')).toBe('ru');
    expect(localeFromPath('/about')).toBe('ru');
    expect(localeFromPath('/ja/about')).toBe('ja');
    expect(localeFromPath('/en/')).toBe('en');
  });

  it('answers null for a path without a language', () => {
    expect(localeFromPath('/home')).toBeNull();
    expect(localeFromPath('/combats/01J/play')).toBeNull();
  });
});

describe('localeFromCookie', () => {
  it('reads a supported cp_locale only', () => {
    expect(localeFromCookie('a=b; cp_locale=es')).toBe('es');
    expect(localeFromCookie('cp_locale=zh')).toBeNull();
    expect(localeFromCookie(undefined)).toBeNull();
  });
});
