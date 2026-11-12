export type Release = () => void;

/**
 * Caps how many heavy calls one caller can have in flight. The worker pool admits only a few calls server-wide, so
 * without this one caller could occupy all of it and turn everyone else's heavy calls into 503s.
 */
export function createHeavyLimiter(maxPerCaller: number): { acquire(key: string): Release | undefined } {
  const inFlight = new Map<string, number>();
  return {
    acquire(key) {
      const current = inFlight.get(key) ?? 0;
      if (current >= maxPerCaller) return undefined;
      inFlight.set(key, current + 1);
      let released = false;
      return () => {
        // Idempotent: a double release must never free a slot another call holds.
        if (released) return;
        released = true;
        const left = (inFlight.get(key) ?? 1) - 1;
        if (left <= 0) inFlight.delete(key);
        else inFlight.set(key, left);
      };
    },
  };
}
