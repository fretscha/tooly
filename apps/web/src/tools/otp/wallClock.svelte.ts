/**
 * The current time as reactive state, refreshed every second while `active()` is true and at once when the page
 * becomes visible again. Browsers slow timers of background tabs down, so a countdown must be computed from this
 * time and never by counting ticks.
 */
export function createWallClock(active: () => boolean): { readonly now: number } {
  let now = $state(Date.now());
  $effect(() => {
    if (!active()) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
    }, 1000);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') now = Date.now();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });
  return {
    get now() {
      return now;
    },
  };
}
