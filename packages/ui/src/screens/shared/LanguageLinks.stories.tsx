import preview from '#.storybook/preview';
import { LOCALES, publicPath } from '@combat-planner/api/client';
import type { PublicPage } from '@combat-planner/api/client';
import { useLocation } from 'react-router';
import { reactRouterParameters, withRouter } from 'storybook-addon-remix-react-router';
import { expect, fireEvent, userEvent, waitFor } from 'storybook/test';
import { storyT } from '../../storybook/storyT.ts';
import { localeNames, storyLocale } from '../../storybook/withLocale.tsx';
import { LanguageLinks } from './LanguageLinks.tsx';

function LocationProbe() {
  const { pathname } = useLocation();
  return <span hidden data-location={pathname} />;
}

const locationOf = (canvasElement: HTMLElement): string | null | undefined =>
  canvasElement.querySelector('[data-location]')?.getAttribute('data-location');

const meta = preview.meta({
  title: 'Screens/LanguageLinks',
  component: LanguageLinks,
  decorators: [withRouter],
  args: { page: 'landing' as PublicPage },
  render: (args) => (
    <>
      <LanguageLinks {...args} />
      <LocationProbe />
    </>
  ),
  parameters: {
    reactRouter: reactRouterParameters({
      location: { path: '/' },
      routing: { path: '*', useStoryElement: true },
    }),
  },
});

export const Default = meta.story({
  tags: ['visual'],
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'LanguageSheet');
    await expect(canvas.getByRole('navigation', { name: t('title') })).toBeVisible();
    await expect(canvas.getAllByRole('link')).toHaveLength(LOCALES.length);
    for (const locale of LOCALES) {
      const link = canvas.getByRole('link', { name: localeNames[locale] });
      await expect(link).toHaveAttribute('href', publicPath(locale, 'landing'));
      await expect(link).toHaveAttribute('lang', locale);
      await expect(link).toHaveAttribute('hreflang', locale);
      await expect(link.getAttribute('aria-current')).toBe(
        locale === storyLocale(globals) ? 'page' : null,
      );
    }
  },
});

export const ChoiceOpensItsPage = meta.story({
  tags: ['!dev'],
  play: async ({ canvas, canvasElement, globals }) => {
    const target = storyLocale(globals) === 'en' ? 'de' : 'en';
    await userEvent.click(canvas.getByRole('link', { name: localeNames[target] }));
    await waitFor(() => expect(locationOf(canvasElement)).toBe(`/${target}/`));
    await expect(canvas.getByRole('link', { name: localeNames[target] })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
});

export const ModifiedClickLeftToBrowser = meta.story({
  tags: ['!dev'],
  play: async ({ canvas, canvasElement, globals }) => {
    const target = storyLocale(globals) === 'en' ? 'de' : 'en';
    const taken: boolean[] = [];
    const watch = (event: MouseEvent) => {
      taken.push(event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener('click', watch);
    try {
      await fireEvent.click(canvas.getByRole('link', { name: localeNames[target] }), {
        ctrlKey: true,
      });
    } finally {
      window.removeEventListener('click', watch);
    }
    await expect(taken).toEqual([false]);
    await expect(locationOf(canvasElement)).toBe('/');
  },
});
