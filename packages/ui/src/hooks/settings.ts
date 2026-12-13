import type { ApiClient, Locale, Settings } from '@combat-planner/api/client';
import { mutation } from './mutations.ts';
import type { MutationContext } from './mutations.ts';
import { queryKeys } from './queryKeys.ts';

export interface LocaleControl {
  current: () => Locale;
  apply: (locale: Locale) => void;
  store: (locale: Locale) => void;
}

export interface SettingsActions {
  update: (patch: Settings) => Promise<Settings>;
}

export const getSettings = (api: ApiClient): Promise<Settings> => api.settings.get();

export function settingsActions(
  api: ApiClient,
  context: MutationContext,
  locale: LocaleControl,
): SettingsActions {
  let latest = 0;
  let pending = 0;
  let baseline: Locale = locale.current();
  return {
    update: mutation(context, {
      send: async (patch: Settings) => {
        latest += 1;
        const token = latest;
        if (pending === 0) baseline = locale.current();
        pending += 1;
        locale.apply(patch.language);
        try {
          const updated = await context.queryClient
            .getMutationCache()
            .build(context.queryClient, {
              mutationKey: queryKeys.settings,
              mutationFn: (next: Settings) => api.settings.update(next),
            })
            .execute(patch);
          baseline = patch.language;
          if (token === latest) locale.store(patch.language);
          return updated;
        } catch (error) {
          if (token === latest) locale.apply(baseline);
          throw error;
        } finally {
          pending -= 1;
        }
      },
      invalidate: [queryKeys.settings, queryKeys.session],
    }),
  };
}
