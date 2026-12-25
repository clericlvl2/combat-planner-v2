import { LOCALES, publicPath } from '@combat-planner/api/client';
import type { Locale, PublicPage } from '@combat-planner/api/client';
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useLocaleChoice } from '../../hooks/useLocaleChoice.ts';
import classes from '../Landing/Landing.module.css';
import { localeNames } from '../Settings/localeNames.ts';

export interface LanguageLinksProps {
  page: PublicPage;
}

const modified = (event: MouseEvent): boolean =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

export function useOpenInLocale(page: PublicPage): (locale: Locale) => void {
  const { choose } = useLocaleChoice();
  const navigate = useNavigate();
  return (locale) => {
    choose(locale);
    void navigate(publicPath(locale, page), { replace: true, viewTransition: false });
  };
}

export function LanguageLinks({ page }: LanguageLinksProps) {
  const { t } = useTranslation('LanguageSheet');
  const { locale: shown } = useLocaleChoice();
  const open = useOpenInLocale(page);

  return (
    <nav className={classes.links} aria-label={t('title')}>
      {LOCALES.map((locale) => (
        <Link
          key={locale}
          className={classes.link}
          to={publicPath(locale, page)}
          lang={locale}
          hrefLang={locale}
          aria-current={locale === shown ? 'page' : undefined}
          onClick={(event) => {
            if (modified(event)) return;
            event.preventDefault();
            open(locale);
          }}
        >
          {localeNames[locale]}
        </Link>
      ))}
    </nav>
  );
}
