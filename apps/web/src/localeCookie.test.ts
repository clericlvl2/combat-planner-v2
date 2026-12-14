import { describe, expect, it } from 'vite-plus/test';
import { readLocaleCookie, writeLocaleCookie } from './localeCookie.ts';

describe('readLocaleCookie', () => {
  it('finds the locale among other cookies', () => {
    expect(readLocaleCookie({ cookie: 'a=1; cp_locale=ja; b=2' })).toBe('ja');
  });

  it('returns null for an unsupported value or no cookie', () => {
    expect(readLocaleCookie({ cookie: 'cp_locale=pt' })).toBeNull();
    expect(readLocaleCookie({ cookie: '' })).toBeNull();
  });

  it('reads back what writeLocaleCookie wrote', () => {
    const written: string[] = [];
    const jar = {
      get cookie() {
        return written.map((entry) => entry.split(';')[0]).join('; ');
      },
      set cookie(value: string) {
        written.push(value);
      },
    };
    writeLocaleCookie(jar, { protocol: 'https:' }, 'es');
    expect(readLocaleCookie(jar)).toBe('es');
  });
});
