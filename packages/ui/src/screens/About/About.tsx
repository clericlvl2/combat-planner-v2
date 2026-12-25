import { useTranslation } from 'react-i18next';
import { useAccount } from '../../hooks/useAccount.ts';
import { LanguageLinks } from '../shared/LanguageLinks.tsx';
import { PageScreen } from '../shared/PageScreen.tsx';
import { PageSection } from '../shared/PageSection.tsx';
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

interface FeatureRowProps {
  label: string;
}

function FeatureRow({ label }: FeatureRowProps) {
  return (
    <li className={classes.row}>
      <span className={classes.label}>{label}</span>
    </li>
  );
}

const features = [
  'featureInitiative',
  'featureHp',
  'featureDefenses',
  'featureConditions',
  'featureEscalation',
  'featurePlayers',
  'featureLibrary',
] as const;

export function About({ version, sourceUrl }: AboutProps) {
  const { t } = useTranslation('About');
  const { session } = useAccount();
  const guest = session === null;
  return (
    <PageScreen title={t('About:title')} section="about" openToGuests>
      <div className={classes.card}>
        <ValueRow label={t('version')} value={version} />
        <ValueRow label={t('rules')} value={t('rulesValue')} />
        <ValueRow label={t('source')} value={t('sourceValue')} href={sourceUrl} />
      </div>
      <PageSection label={t('features')}>
        <div className={classes.card}>
          <ul className={classes.list}>
            {features.map((feature) => (
              <FeatureRow key={feature} label={t(feature)} />
            ))}
          </ul>
        </div>
      </PageSection>
      <div className={classes.card}>
        <NoteRow label={t('credits')} note={t('creditsNote')} />
      </div>
      <p className={classes.legal} lang="en">
        {t('About:legal')}
      </p>
      {guest ? (
        <div className={classes.languages}>
          <LanguageLinks page="about" />
        </div>
      ) : null}
    </PageScreen>
  );
}
