import type { Locale } from '@combat-planner/api/client';
import { describe, expect, it, vi } from 'vite-plus/test';
import { queryKeys } from '../../src/hooks/queryKeys.ts';
import { settingsActions } from '../../src/hooks/settings.ts';
import { flush, harness } from './helpers.ts';

const setup = () => {
  const context = harness();
  const events: string[] = [];
  let current: Locale = 'en';
  const locale = {
    current: () => current,
    apply: (next: Locale) => {
      current = next;
      events.push(`apply ${next}`);
    },
    store: (next: Locale) => {
      events.push(`store ${next}`);
    },
  };
  const invalidate = vi.spyOn(context.queryClient, 'invalidateQueries');
  return { context, events, invalidate, actions: settingsActions(context.api, context, locale) };
};

describe('settingsActions', () => {
  it('applies the locale before the server answers and invalidates the settings and the session', async () => {
    const { actions, context, events, invalidate } = setup();
    const pending = actions.update({ language: 'ja' });
    expect(events).toEqual(['apply ja']);
    await expect(pending).resolves.toEqual({ language: 'ja' });
    expect(events).toEqual(['apply ja', 'store ja']);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      queryKeys.settings,
      queryKeys.session,
    ]);
    await expect(context.api.settings.get()).resolves.toEqual({ language: 'ja' });
  });

  it('restores the previous locale on failure and Retry applies it again', async () => {
    const { actions, context, events, invalidate } = setup();
    context.api.failNext('network');
    const updated = actions.update({ language: 'ru' });
    await flush();
    expect(events).toEqual(['apply ru', 'apply en']);
    expect(invalidate).not.toHaveBeenCalled();
    context.toasts[0]?.action?.onAction();
    await expect(updated).resolves.toEqual({ language: 'ru' });
    expect(events).toEqual(['apply ru', 'apply en', 'apply ru', 'store ru']);
    await expect(context.api.settings.get()).resolves.toEqual({ language: 'ru' });
  });

  it('stores only the latest of overlapping saves', async () => {
    const { actions, context, events } = setup();
    context.api.holdNextExchange();
    const first = actions.update({ language: 'de' });
    const second = actions.update({ language: 'fr' });
    await flush();
    context.api.releaseReplies();
    await Promise.all([first, second]);
    expect(events).toEqual(['apply de', 'apply fr', 'store fr']);
  });

  it('rolls back only the latest of overlapping saves, to the locale before the first', async () => {
    const { actions, context, events } = setup();
    context.api.holdNextExchange();
    void actions.update({ language: 'de' });
    await flush();
    context.api.failNext('network');
    void actions.update({ language: 'fr' });
    await flush();
    expect(events).toEqual(['apply de', 'apply fr', 'apply en']);
  });
});
