import { getContext, setContext } from 'svelte';
import type { Locale } from './locale.ts';

/**
 * What every component of a tool UI needs from the page: the locale (Paraglide is compiled with the baseLocale
 * strategy, so islands pass it explicitly), the runtime flags that decide whether "Use via API" is shown, and the
 * tool's single polite live region.
 */
export interface ToolEnv {
  readonly locale: Locale;
  readonly apiEnabled: boolean;
  readonly serverTools: boolean;
}

const ENV_KEY = Symbol('tooly:tool-env');
const ANNOUNCE_KEY = Symbol('tooly:announce');

const DEFAULT_ENV: ToolEnv = { locale: 'en', apiEnabled: false, serverTools: false };

export function setToolEnv(env: ToolEnv): void {
  setContext(ENV_KEY, env);
}

export function getToolEnv(): ToolEnv {
  return getContext<ToolEnv | undefined>(ENV_KEY) ?? DEFAULT_ENV;
}

export type Announce = (text: string) => void;

export function setAnnouncer(announce: Announce): void {
  setContext(ANNOUNCE_KEY, announce);
}

export function getAnnouncer(): Announce {
  return getContext<Announce | undefined>(ANNOUNCE_KEY) ?? (() => undefined);
}

/** Context entries for `mount`/`render` (component tests, or mounting a tool UI outside the loader). */
export function toolContextEntries(env: Partial<ToolEnv> = {}, announce?: Announce): Map<symbol, unknown> {
  const entries = new Map<symbol, unknown>([[ENV_KEY, { ...DEFAULT_ENV, ...env }]]);
  if (announce) entries.set(ANNOUNCE_KEY, announce);
  return entries;
}
