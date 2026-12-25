import { publicPath } from '@combat-planner/api/client';
import { useCallback } from 'react';
import { useLocaleChoice } from '../../hooks/useLocaleChoice.ts';
import type { DrawerSection } from '../../organisms/Drawer/Drawer.tsx';

export const HOME_DISPATCH_PATH = '/home';

export function useSectionPath(): (section: DrawerSection) => string {
  const { locale } = useLocaleChoice();
  return useCallback(
    (section) => (section === 'about' ? publicPath(locale, 'about') : `/${section}`),
    [locale],
  );
}
