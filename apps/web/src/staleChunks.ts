import type { ErrorTarget } from './errorReports.ts';

export const RELOAD_KEY = 'combat-planner:stale-chunk-reload';
export const RELOAD_GUARD_MS = 10_000;

export interface StaleChunkOptions {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  reload: () => void;
  now?: () => number;
}

export function reloadOnStaleChunk(
  target: ErrorTarget,
  { storage, reload, now = Date.now }: StaleChunkOptions,
): () => void {
  const onPreloadError = (event: Event): void => {
    try {
      const last = Number(storage.getItem(RELOAD_KEY));
      if (Number.isFinite(last) && now() - last < RELOAD_GUARD_MS) return;
      storage.setItem(RELOAD_KEY, String(now()));
    } catch {
      return;
    }
    event.preventDefault();
    reload();
  };
  target.addEventListener('vite:preloadError', onPreloadError);
  return () => target.removeEventListener('vite:preloadError', onPreloadError);
}
