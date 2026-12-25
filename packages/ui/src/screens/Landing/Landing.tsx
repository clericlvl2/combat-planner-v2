import { publicPath } from '@combat-planner/api/client';
import type { Locale } from '@combat-planner/api/client';
import { IconLanguage } from '@tabler/icons-react';
import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../atoms/Button/Button.tsx';
import { Logo } from '../../atoms/Logo/Logo.tsx';
import { useLocaleChoice } from '../../hooks/useLocaleChoice.ts';
import { localeNames } from '../Settings/localeNames.ts';
import { LanguageLinks, useOpenInLocale } from '../shared/LanguageLinks.tsx';
import { LanguageSheet } from '../shared/LanguageSheet.tsx';
import classes from './Landing.module.css';
import { LandingTable } from './LandingTable.tsx';
import type { LandingSize } from './LandingTable.tsx';

export interface LandingProps {
  sourceUrl: string;
  suggestedLocale?: () => Locale | null;
}

const phoneSize: LandingSize = { width: 384, height: 832 };

function useSize(element: HTMLElement | null): { size: LandingSize; measured: boolean } {
  const [size, setSize] = useState<LandingSize>(phoneSize);
  const [measured, setMeasured] = useState(false);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      const next = { width, height };
      setSize((current) =>
        current.width === next.width && current.height === next.height ? current : next,
      );
      setMeasured(true);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { size, measured };
}

export function Landing({ sourceUrl, suggestedLocale }: LandingProps) {
  const { t } = useTranslation(['Landing', 'LanguageSheet', 'About']);
  const { locale } = useLocaleChoice();
  const [languageOpen, setLanguageOpen] = useState(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const { size, measured } = useSize(root);
  const navigate = useNavigate();
  const languageName = localeNames[locale];
  const openInLocale = useOpenInLocale('landing');
  const suggested = suggestedLocale?.() ?? null;

  return (
    <div ref={setRoot} className={classes.root} data-landing="">
      <div className={classes.main}>
        <div className={classes.copy}>
          <div className={classes.brand}>
            <span className={classes.logo} aria-hidden="true">
              <Logo size={24} />
            </span>
            <span className={classes.name}>{t('Landing:name')}</span>
            <Button
              className={classes.language}
              variant="ghost"
              size="S"
              icon={IconLanguage}
              aria-label={t('LanguageSheet:current', { name: languageName })}
              aria-haspopup="dialog"
              onClick={() => setLanguageOpen(true)}
            >
              {languageName}
            </Button>
          </div>
          <h1 className={classes.title}>{t('Landing:title')}</h1>
          <div className={classes.actions}>
            <Button variant="primary" fullWidth to="/auth/sign-up">
              {t('Landing:signUp')}
            </Button>
            <Button variant="secondary" fullWidth to="/auth/sign-in">
              {t('Landing:signIn')}
            </Button>
          </div>
          {suggested && suggested !== locale ? (
            <Button
              className={classes.suggestion}
              variant="secondary"
              size="S"
              icon={IconLanguage}
              lang={suggested}
              onClick={() => openInLocale(suggested)}
            >
              {localeNames[suggested]}
            </Button>
          ) : null}
        </div>
        <LandingTable size={size} measured={measured} />
      </div>
      <footer className={classes.footer}>
        <div className={classes.links}>
          <Link className={classes.link} to={publicPath(locale, 'about')}>
            {t('Landing:about')}
          </Link>
          <a className={classes.link} href={sourceUrl} target="_blank" rel="noopener noreferrer">
            {t('Landing:source')}
          </a>
        </div>
        <LanguageLinks page="landing" />
        <p className={classes.legal} lang="en">
          {t('About:legal')}
        </p>
      </footer>
      <div className={classes.overlays}>
        <LanguageSheet
          opened={languageOpen}
          onClose={() => setLanguageOpen(false)}
          onChoose={(next) =>
            void navigate(publicPath(next, 'landing'), { replace: true, viewTransition: false })
          }
        />
      </div>
    </div>
  );
}
