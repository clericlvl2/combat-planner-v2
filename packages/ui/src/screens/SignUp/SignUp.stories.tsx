import preview from '#.storybook/preview';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { reactRouterParameters, withRouter } from 'storybook-addon-remix-react-router';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { scenario } from '../../api/scenarios.ts';
import { useLocaleChoice } from '../../hooks/useLocaleChoice.ts';
import type { FakeAccount } from '../../api/scenarios.ts';
import { fakeApiOf } from '../../storybook/withApi.tsx';
import { storyLocale } from '../../storybook/withLocale.tsx';
import { localeNames } from '../Settings/localeNames.ts';
import { SignUp } from './SignUp.tsx';
import { storyT } from '../../storybook/storyT.ts';

const ferryAccount: FakeAccount = {
  userId: 'dm-ferry',
  email: 'dm@ferry.games',
  password: 'ferry-crossing',
  displayName: 'Ferry DM',
  language: 'en',
};

const signedOut = scenario({ session: null, accounts: [ferryAccount] });

function StoredLocaleProbe() {
  const { chosen } = useLocaleChoice();
  const [, refresh] = useState(0);
  useTranslation();
  useLocation();
  useEffect(() => {
    const timer = setInterval(() => refresh((count) => count + 1), 50);
    return () => clearInterval(timer);
  }, []);
  return <span hidden data-stored-locale={chosen() ?? ''} />;
}

const storedLocaleOf = (canvasElement: HTMLElement): string | null | undefined =>
  canvasElement.querySelector('[data-stored-locale]')?.getAttribute('data-stored-locale');

type Canvas = ReturnType<typeof within>;

const fill = async (
  canvas: Canvas,
  name: string,
  email: string,
  password: string,
  t: TFunction,
) => {
  await userEvent.type(canvas.getByRole('textbox', { name: t('displayName') }), name);
  await userEvent.type(canvas.getByRole('textbox', { name: t('email') }), email);
  await userEvent.type(canvas.getByLabelText(t('password')), password);
};

const meta = preview.meta({
  title: 'Screens/SignUp',
  component: SignUp,
  decorators: [withRouter],
  args: { onRedirect: fn() },
  render: (args) => (
    <>
      <SignUp {...args} />
      <StoredLocaleProbe />
    </>
  ),
  parameters: {
    phoneFrame: true,
    scenario: signedOut,
    reactRouter: reactRouterParameters({
      location: { path: '/auth/sign-up' },
      routing: { path: '*', useStoryElement: true },
    }),
  },
});

export const Default = meta.story({
  tags: ['visual'],
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'SignUp');
    const title = canvas.getByRole('heading', { level: 1, name: t('title') });
    await expect(title).toBeVisible();
    const logo = title.previousElementSibling?.getBoundingClientRect();
    const heading = title.getBoundingClientRect();
    await expect(logo?.width).toBe(44);
    await expect(logo === undefined ? 0 : logo.right).toBeLessThanOrEqual(heading.left);
    await expect(logo === undefined ? 0 : logo.bottom).toBeGreaterThan(heading.top);
    await expect(canvas.getByRole('textbox', { name: t('displayName') })).toBeVisible();
    await expect(canvas.getByRole('button', { name: t('submit') })).toBeDisabled();
    await expect(canvas.getByRole('link', { name: t('signIn') })).toHaveAttribute(
      'href',
      '/auth/sign-in',
    );
    canvas.getByRole('textbox', { name: t('displayName') }).focus();
  },
});

export const EmailAlreadyTaken = meta.story({
  tags: ['visual'],
  play: async ({ canvas, globals, loaded }) => {
    const t = storyT(globals, 'SignUp');
    await fill(canvas, 'Ferry DM', 'dm@ferry.games', 'longer-password', t);
    await userEvent.click(canvas.getByRole('button', { name: t('submit') }));
    await expect(await canvas.findByText(t('emailTaken'))).toBeVisible();
    await expect(canvas.getByRole('textbox', { name: t('email') })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(canvas.getByRole('button', { name: t('submit') })).toBeDisabled();
    const password = canvas.getByLabelText(t('password'));
    await userEvent.clear(password);
    await userEvent.type(password, '12345');
    password.blur();
    await expect(await canvas.findByText(t('tooShort'))).toBeVisible();
    await expect(
      fakeApiOf(loaded).calls.filter((call) => call.method === 'auth.signUp'),
    ).toHaveLength(1);
  },
});

export const SignUpFailed = meta.story({
  play: async ({ canvas, globals, loaded }) => {
    const t = storyT(globals, 'SignUp');
    await fill(canvas, 'Ferry DM', 'new@ferry.games', 'longer-password', t);
    fakeApiOf(loaded).failNext('invalid');
    await userEvent.click(canvas.getByRole('button', { name: t('submit') }));
    await expect(await canvas.findByText(t('failed'))).toBeVisible();
    await expect(canvas.queryByText(t('emailTaken'))).toBeNull();
    await expect(canvas.getByRole('button', { name: t('submit') })).toBeEnabled();
    await userEvent.type(canvas.getByLabelText(t('password')), '!');
    await expect(canvas.queryByText(t('failed'))).toBeNull();
  },
});

export const EmptyFields = meta.story({
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'SignUp');
    await userEvent.click(canvas.getByRole('textbox', { name: t('displayName') }));
    await userEvent.tab();
    await userEvent.type(canvas.getByRole('textbox', { name: t('email') }), 'ferry');
    await userEvent.tab();
    await userEvent.tab();
    await expect(canvas.getByText(t('enterName'))).toBeVisible();
    await expect(canvas.getByText(t('invalidEmail'))).toBeVisible();
    await expect(canvas.getByText(t('tooShort'))).toBeVisible();
    await expect(canvas.getByRole('button', { name: t('submit') })).toBeDisabled();
  },
});

export const LongName = meta.story({
  tags: ['visual'],
  play: async ({ canvas, globals }) => {
    const t = storyT(globals, 'SignUp');
    const name = canvas.getByRole('textbox', { name: t('displayName') });
    await userEvent.type(name, 'Капитан стражи переправы у Чёрной воды!!');
    await expect(name).toHaveValue('Капитан стражи переправы у Чёрной воды!!');
    await expect(canvas.getByText('40/40')).toBeVisible();
    await expect(canvas.getByRole('button', { name: t('submit') })).toBeDisabled();
  },
});

export const GitHubSignUp = meta.story({
  name: 'GitHub Sign Up',
  parameters: {
    scenario: scenario({ session: null, accounts: [ferryAccount], providers: ['github'] }),
  },
  play: async ({ args, canvas, globals }) => {
    const t = storyT(globals, 'SignUp');
    await userEvent.click(await canvas.findByRole('button', { name: t('SignIn:github') }));
    await waitFor(() => expect(args.onRedirect).toHaveBeenCalledOnce());
    await expect(canvas.queryByRole('button', { name: t('SignIn:google') })).toBeNull();
  },
});

export const SendsChosenLanguage = meta.story({
  tags: ['!dev'],
  play: async ({ canvas, globals, loaded }) => {
    const language = storyT(globals, 'LanguageSheet');
    const target = storyLocale(globals) === 'en' ? 'de' : 'en';
    const t = storyT({ locale: target }, 'SignUp');
    const name = localeNames[storyLocale(globals)];
    await userEvent.click(canvas.getByRole('button', { name: language('current', { name }) }));
    await userEvent.click(await canvas.findByRole('radio', { name: localeNames[target] }));
    await expect(await canvas.findByRole('heading', { level: 1, name: t('title') })).toBeVisible();
    await fill(canvas, 'Nova', 'nova@ferry.games', 'ferry-crossing', t);
    await userEvent.click(canvas.getByRole('button', { name: t('submit') }));
    await waitFor(() =>
      expect(
        fakeApiOf(loaded)
          .calls.filter((call) => call.method === 'auth.signUp')
          .map((call) => call.args[0]),
      ).toEqual([expect.objectContaining({ email: 'nova@ferry.games', language: target })]),
    );
  },
});

export const StoresShownLanguageOnSuccess = meta.story({
  tags: ['!dev'],
  play: async ({ canvas, canvasElement, globals }) => {
    const t = storyT(globals, 'SignUp');
    await expect(storedLocaleOf(canvasElement)).toBe('');
    await fill(canvas, 'Nova', 'nova@ferry.games', 'ferry-crossing', t);
    await userEvent.click(canvas.getByRole('button', { name: t('submit') }));
    await waitFor(() => expect(storedLocaleOf(canvasElement)).toBe(storyLocale(globals)));
  },
});

export const SocialButtonStoresShownLanguage = meta.story({
  tags: ['!dev'],
  parameters: {
    scenario: scenario({ session: null, accounts: [ferryAccount], providers: ['github'] }),
  },
  play: async ({ args, canvas, canvasElement, globals }) => {
    const t = storyT(globals, 'SignUp');
    await expect(storedLocaleOf(canvasElement)).toBe('');
    await userEvent.click(await canvas.findByRole('button', { name: t('SignIn:github') }));
    await waitFor(() => expect(args.onRedirect).toHaveBeenCalledOnce());
    await waitFor(() => expect(storedLocaleOf(canvasElement)).toBe(storyLocale(globals)));
  },
});

export const SubmitWaits = meta.story({
  tags: ['!dev'],
  play: async ({ canvas, globals, loaded }) => {
    const t = storyT(globals, 'SignUp');
    await fill(canvas, 'Nova', 'nova@ferry.games', 'ferry-crossing', t);
    fakeApiOf(loaded).holdNext();
    const submit = canvas.getByRole('button', { name: t('submit') });
    await userEvent.click(submit);
    await waitFor(() => expect(submit).toHaveAttribute('aria-busy', 'true'));
    await expect(submit).toBeDisabled();
  },
});
