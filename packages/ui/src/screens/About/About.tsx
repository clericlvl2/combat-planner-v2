import { IconLanguage } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '../../atoms/Button/Button.tsx';
import { useAccount } from '../../hooks/useAccount.ts';
import { useLocaleChoice } from '../../hooks/useLocaleChoice.ts';
import { localeNames } from '../Settings/localeNames.ts';
import { LanguageSheet } from '../shared/LanguageSheet.tsx';
import { PageScreen } from '../shared/PageScreen.tsx';
import classes from './About.module.css';

export interface AboutProps {
  version: string;
  sourceUrl: string;
}

interface ValueRowProps {
  label: string;
  value: string;
  href?: string;
}

function ValueRow({ label, value, href }: ValueRowProps) {
  const content = (
    <>
      <span className={classes.label}>{label}</span>
      <span className={classes.value}>{value}</span>
    </>
  );
  return href ? (
    <a className={classes.row} href={href} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <div className={classes.row}>{content}</div>
  );
}

interface NoteRowProps {
  label: string;
  note: string;
}

function NoteRow({ label, note }: NoteRowProps) {
  return (
    <div className={classes.row} data-stacked="">
      <span className={classes.label}>{label}</span>
      <span className={classes.note}>{note}</span>
    </div>
  );
}

export function About({ version, sourceUrl }: AboutProps) {
  const { t } = useTranslation(['About', 'LanguageSheet']);
  const { session } = useAccount();
  const { locale } = useLocaleChoice();
  const navigate = useNavigate();
  const [languageOpen, setLanguageOpen] = useState(false);
  const guest = session === null;
  const languageName = localeNames[locale];
  return (
    <PageScreen
      title={t('About:title')}
      section="about"
      openToGuests
      overlays={
        guest ? (
          <LanguageSheet
            opened={languageOpen}
            onClose={() => setLanguageOpen(false)}
            onChoose={(next) =>
              void navigate(`/${next}/about`, { replace: true, viewTransition: false })
            }
          />
        ) : null
      }
    >
      <div className={classes.card}>
        <ValueRow label={t('version')} value={version} />
        <ValueRow label={t('rules')} value={t('rulesValue')} />
        <ValueRow label={t('source')} value={t('sourceValue')} href={sourceUrl} />
      </div>
      <p className={classes.text}>{t('description')}</p>
      <div className={classes.card}>
        <NoteRow label={t('privacy')} note={t('privacyNote')} />
        <NoteRow label={t('credits')} note={t('creditsNote')} />
      </div>
      <p className={classes.legal} lang="en">
        {t('About:legal')}
      </p>
      {guest ? (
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
      ) : null}
    </PageScreen>
  );
}
