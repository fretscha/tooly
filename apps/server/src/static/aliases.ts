import type { Registry } from '@tooly/tools';

/** Locales whose pages live under a path prefix; English is the unprefixed default. */
export const PREFIXED_LOCALES = ['de'] as const;
export type PrefixedLocale = (typeof PREFIXED_LOCALES)[number];

/**
 * Location for a legacy alias slug, or undefined. Built only from the registry, basePath and a known locale, never
 * from request input. Legacy slugs were never localised, so `/de/<slug>` maps to the German page of the same tool.
 */
export function aliasLocation(
  registry: Registry,
  basePath: string,
  slug: string,
  locale?: PrefixedLocale,
): string | undefined {
  const hit = registry.resolveAlias(slug);
  if (!hit) return undefined;
  const query = new URLSearchParams({ mode: hit.mode.id, ...hit.params });
  const prefix = locale === undefined ? '' : `/${locale}`;
  return `${basePath}${prefix}/${hit.tool.slug}?${query.toString()}`;
}
