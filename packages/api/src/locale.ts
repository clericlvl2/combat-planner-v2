import { z } from 'zod';

export const LOCALES = ['en', 'de', 'es', 'fr', 'ja', 'ru'] as const;
export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;

export const LOCALE_COOKIE = 'cp_locale';

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && LOCALES.some((locale) => locale === value);

export function browserLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.toLowerCase().split('-')[0];
    const locale = LOCALES.find((candidate) => candidate === primary);
    if (locale) return locale;
  }
  return 'en';
}

export const acceptLanguages = (header: string | null): string[] =>
  (header ?? '')
    .split(',')
    .map((part) => part.split(';')[0]?.trim() ?? '')
    .filter((language) => language !== '');

const qualityOf = (parameters: readonly string[]): number => {
  for (const parameter of parameters) {
    const [name, value] = parameter.split('=').map((part) => part.trim().toLowerCase());
    if (name !== 'q') continue;
    const quality = Number(value);
    return Number.isFinite(quality) ? quality : 0;
  }
  return 1;
};

export function parseAcceptLanguage(header: string | null | undefined): string[] {
  const entries = (header ?? '')
    .split(',')
    .map((part, index) => {
      const [range = '', ...parameters] = part.split(';');
      const primary = range.trim().toLowerCase().split('-')[0] ?? '';
      return { primary, quality: qualityOf(parameters), index };
    })
    .filter(({ primary, quality }) => primary !== '' && primary !== '*' && quality > 0);
  entries.sort((a, b) => b.quality - a.quality || a.index - b.index);
  return entries.map(({ primary }) => primary);
}

export interface LocaleRequest {
  cookieHeader?: string | null;
  acceptLanguage?: string | null;
}

const cookieValue = (header: string | null | undefined, name: string): string | undefined => {
  for (const part of (header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return undefined;
};

export function localeFromRequest({ cookieHeader, acceptLanguage }: LocaleRequest): Locale {
  const cookie = cookieValue(cookieHeader, LOCALE_COOKIE);
  if (isLocale(cookie)) return cookie;
  if (acceptLanguage === undefined || acceptLanguage === null || acceptLanguage.trim() === '')
    return 'ru';
  return parseAcceptLanguage(acceptLanguage).find(isLocale) ?? 'en';
}
