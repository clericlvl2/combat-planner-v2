import preview from '#.storybook/preview';
import { useLocation } from 'react-router';
import { reactRouterParameters, withRouter } from 'storybook-addon-remix-react-router';
import { expect, userEvent, waitFor } from 'storybook/test';
import { scenario } from '../../api/scenarios.ts';
import { About } from './About.tsx';
import { storyT } from '../../storybook/storyT.ts';
import { localeNames, storyLocale } from '../../storybook/withLocale.tsx';

const sourceUrl = 'https://github.com/clericlvl2/combat-planner-v2';

function LocationProbe() {
  const { pathname } = useLocation();
  return <span hidden data-location={pathname} />;
}

const locationOf = (canvasElement: HTMLElement): string | null | undefined =>
  canvasElement.querySelector('[data-location]')?.getAttribute('data-location');

const meta = preview.meta({
  title: 'Screens/About',
  component: About,
  decorators: [withRouter],
  args: { version: '2.0.0', sourceUrl },
  render: (args) => (
    <>
      <About {...args} />
      <LocationProbe />
    </>
  ),
  parameters: {
    phoneFrame: { overlay: true },
    reactRouter: reactRouterParameters({
      location: { path: '/about' },
      routing: { path: '*', useStoryElement: true },
    }),
  },
});

export const Default = meta.story({
  tags: ['visual'],
  play: async ({ canvas, canvasElement, globals }) => {
    const t = storyT(globals, 'About');
    await expect(canvas.getByRole('heading', { level: 1, name: t('title') })).toBeVisible();
    await expect(canvas.getByText('2.0.0')).toBeVisible();
    await expect(canvas.getByText('13th Age')).toBeVisible();
    await expect(canvas.getByRole('link', { name: `${t('source')} GitHub` })).toHaveAttribute(
      'href',
      sourceUrl,
    );
    await expect(
      [...canvasElement.querySelectorAll('a[href^="http"]')].map((link) =>
        link.getAttribute('href'),
      ),
    ).toEqual([sourceUrl]);
    await expect(canvas.getByText(t('legal'))).toBeVisible();
    await expect(canvas.getByText(t('legal'))).toHaveAttribute('lang', 'en');
    await expect(
      canvas.queryByRole('button', {
        name: storyT(globals, 'LanguageSheet')('current', {
          name: localeNames[storyLocale(globals)],
        }),
      }),
    ).toBeNull();
  },
});

export const Guest = meta.story({
  parameters: { scenario: scenario({ session: null }) },
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'About');
    await expect(canvas.getByRole('heading', { level: 1, name: t('title') })).toBeVisible();
    await expect(await canvas.findByRole('button', { name: t('PageHeader:back') })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: t('PageHeader:openNavigation') })).toBeNull();
    await expect(
      canvas.getByRole('button', {
        name: t('LanguageSheet:current', { name: localeNames[storyLocale(globals)] }),
      }),
    ).toBeVisible();
  },
});

export const LanguageSheetOpens = meta.story({
  tags: ['!dev'],
  parameters: { scenario: scenario({ session: null }) },
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'LanguageSheet');
    const name = localeNames[storyLocale(globals)];
    await userEvent.click(await canvas.findByRole('button', { name: t('current', { name }) }));
    await expect(await canvas.findByRole('dialog')).toBeVisible();
  },
});

export const LanguageChoiceOpensItsPage = meta.story({
  tags: ['!dev'],
  parameters: { scenario: scenario({ session: null }) },
  play: async ({ canvas, canvasElement, globals }) => {
    const t = storyT(globals, 'LanguageSheet');
    const target = storyLocale(globals) === 'en' ? 'de' : 'en';
    const name = localeNames[storyLocale(globals)];
    await expect(locationOf(canvasElement)).toBe('/about');
    await userEvent.click(await canvas.findByRole('button', { name: t('current', { name }) }));
    await userEvent.click(await canvas.findByRole('radio', { name: localeNames[target] }));
    await waitFor(() => expect(locationOf(canvasElement)).toBe(`/${target}/about`));
  },
});
