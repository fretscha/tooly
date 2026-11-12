import * as v from 'valibot';
import { logWarning } from './log.ts';

/**
 * Removes trailing slashes. This must run in the browser, not only at build time: the server replaces the build
 * placeholder "/__TOOLY_BASE__" with "/" when the base path is empty, and "/" has to become "" here or every URL
 * would start with "//" (a protocol-relative URL to another host).
 */
export function normaliseBase(raw: string): string {
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 47 /* "/" */) end -= 1;
  return raw.slice(0, end);
}

export function joinBase(base: string, path: string): string {
  if (!path.startsWith('/')) throw new Error(`url(): path "${path}" must start with "/"`);
  return `${base}${path}`;
}

/** Base path without a trailing slash; "" when the site is served from the root. */
export const BASE: string = normaliseBase(import.meta.env.BASE_URL);

/** Base-absolute URL for an internal path such as "/codec" or "/config.json". */
export function url(path: string): string {
  return joinBase(BASE, path);
}

export interface CustomLink {
  label: string;
  url: string;
}

export interface PublicConfig {
  basePath: string;
  serverTools: boolean;
  apiEnabled: boolean;
  toolsDisabled: string[];
  customLinks: CustomLink[];
  defaultLocale: 'en' | 'de';
}

export const DEFAULT_CONFIG: Readonly<PublicConfig> = Object.freeze({
  basePath: BASE,
  serverTools: false,
  apiEnabled: false,
  toolsDisabled: [],
  customLinks: [],
  defaultLocale: 'en',
});

const MAX_CUSTOM_LINKS = 20;
const MAX_LABEL_LENGTH = 40;
const MAX_URL_LENGTH = 2048;

/** Re-checked in the browser even though the server validates too: a static host may serve any config.json. */
function isSafeHttpUrl(value: string): boolean {
  if (value.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.username === '' && parsed.password === ''
    );
  } catch {
    return false;
  }
}

export function safeCustomLinks(links: readonly CustomLink[]): CustomLink[] {
  return links
    .filter((link) => link.label.length > 0 && link.label.length <= MAX_LABEL_LENGTH && isSafeHttpUrl(link.url))
    .slice(0, MAX_CUSTOM_LINKS);
}

const LinkSchema = v.object({ label: v.string(), url: v.string() });

// Each field falls back on its own, so one bad field does not discard the rest of the server's settings.
const ConfigSchema = v.object({
  basePath: v.fallback(v.string(), DEFAULT_CONFIG.basePath),
  serverTools: v.fallback(v.boolean(), false),
  apiEnabled: v.fallback(v.boolean(), false),
  toolsDisabled: v.fallback(v.array(v.string()), () => []),
  customLinks: v.fallback(
    v.pipe(
      v.array(v.unknown()),
      v.transform((items) => items.flatMap((item) => (v.is(LinkSchema, item) ? [item] : []))),
    ),
    () => [],
  ),
  defaultLocale: v.fallback(v.picklist(['en', 'de']), 'en'),
});

export function parsePublicConfig(raw: unknown): PublicConfig {
  const result = v.safeParse(ConfigSchema, raw);
  if (!result.success) return { ...DEFAULT_CONFIG, toolsDisabled: [], customLinks: [] };
  return { ...result.output, customLinks: safeCustomLinks(result.output.customLinks) };
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** One request per page load; every failure resolves to the defaults so the page keeps working without a server. */
export function createConfigLoader(fetchImpl: FetchLike): () => Promise<PublicConfig> {
  let pending: Promise<PublicConfig> | undefined;
  const load = async (): Promise<PublicConfig> => {
    try {
      const response = await fetchImpl(url('/config.json'), {
        cache: 'no-store',
        credentials: 'same-origin',
        mode: 'same-origin',
        redirect: 'error',
      });
      if (!response.ok) {
        logWarning('loadPublicConfig', `config.json answered ${String(response.status)}; using defaults`);
        return parsePublicConfig(undefined);
      }
      return parsePublicConfig(await response.json());
    } catch (error) {
      logWarning('loadPublicConfig', 'config.json could not be loaded; using defaults', error);
      return parsePublicConfig(undefined);
    }
  };
  return () => {
    pending ??= load();
    return pending;
  };
}

// globalThis.fetch is looked up per call so tests and polyfills that replace it later are honoured.
export const loadPublicConfig: () => Promise<PublicConfig> = createConfigLoader((input, init) =>
  globalThis.fetch(input, init),
);
