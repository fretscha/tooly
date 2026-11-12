import type { Registry } from '@tooly/tools';

/** Location for a legacy alias slug, or undefined. Built only from the registry and basePath, never from request input. */
export function aliasLocation(registry: Registry, basePath: string, slug: string): string | undefined {
  const hit = registry.resolveAlias(slug);
  if (!hit) return undefined;
  const query = new URLSearchParams({ mode: hit.mode.id, ...hit.params });
  return `${basePath}/${hit.tool.slug}?${query.toString()}`;
}
