import { describe, expect, it, vi } from 'vite-plus/test';
import { createTabLocale, watchSession } from './tabLocale.ts';

const setup = (session: boolean) => {
  const state = { session };
  const tab = createTabLocale({
    initial: 'de',
    fallback: () => 'fr',
    hasSession: () => state.session,
  });
  return { state, tab };
};

describe('createTabLocale', () => {
  it('remembers a viewed locale without a session', () => {
    const { tab } = setup(false);
    tab.remember('ja');
    expect(tab.current()).toBe('ja');
  });

  it('ignores a viewed locale with a session', () => {
    const { tab } = setup(true);
    tab.remember('ja');
    expect(tab.current()).toBe('de');
  });

  it('takes an explicit choice with a session', () => {
    const { tab } = setup(true);
    tab.choose('es');
    expect(tab.current()).toBe('es');
  });

  it('resets to the fallback when a session ends', () => {
    const { tab } = setup(true);
    tab.choose('ja');
    tab.sessionEnded();
    expect(tab.current()).toBe('fr');
  });

  it('resets to the fallback when a session starts', () => {
    const { tab } = setup(false);
    tab.remember('ja');
    tab.sessionStarted();
    expect(tab.current()).toBe('fr');
  });
});

describe('watchSession', () => {
  const setupWatch = (initial: unknown) => {
    let value = initial;
    let listener = (): void => undefined;
    const onStart = vi.fn();
    const onEnd = vi.fn();
    watchSession(
      {
        subscribe: (next) => {
          listener = next;
          return () => undefined;
        },
      },
      () => value,
      { onStart, onEnd },
    );
    const set = (next: unknown) => {
      value = next;
      listener();
    };
    return { set, onStart, onEnd };
  };

  it.each([[undefined], [null]])('fires when a session replaces %s', (before) => {
    const { set, onStart } = setupWatch(before);
    set({ language: 'de' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('does not fire when a refetch keeps the session', () => {
    const { set, onStart, onEnd } = setupWatch({ language: 'de' });
    set({ language: 'ru' });
    expect(onStart).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it.each([[null], [undefined]])('fires the end when the session becomes %s', (after) => {
    const { set, onStart, onEnd } = setupWatch({ language: 'de' });
    set(after);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('fires again after the session ends and a new one starts', () => {
    const { set, onStart } = setupWatch(undefined);
    set({ language: 'de' });
    set(null);
    set({ language: 'de' });
    expect(onStart).toHaveBeenCalledTimes(2);
  });
});
