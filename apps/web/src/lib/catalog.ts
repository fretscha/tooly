import type { Category, ToolDef } from '@tooly/tools';
import type { PublicConfig } from './config.ts';
import type { SearchEntry } from './search.ts';

/**
 * Turns registry manifests into plain data for pages and islands. Only type imports from @tooly/tools: the
 * functions run in Astro frontmatter at build time, and isToolVisible also runs in the browser.
 */

// The order categories appear in on the home page and in the navigation; stable across builds.
export const CATEGORY_ORDER: readonly Category[] = [
  'data-formats',
  'encode',
  'crypto',
  'ids',
  'network',
  'text',
  'time',
  'numbers',
  'web',
  'devops',
  'validate',
];

export function isServerOnly(tool: ToolDef): boolean {
  return tool.modes.length > 0 && tool.modes.every((mode) => mode.runsOn === 'server');
}

export function hasServerMode(tool: ToolDef): boolean {
  return tool.modes.some((mode) => mode.runsOn === 'server');
}

export function isToolVisible(
  tool: { slug: string; serverOnly: boolean },
  config: Pick<PublicConfig, 'serverTools' | 'toolsDisabled'>,
): boolean {
  if (config.toolsDisabled.includes(tool.slug)) return false;
  return !tool.serverOnly || config.serverTools;
}

export interface AliasPage {
  slug: string;
  tool: string;
  mode: string;
  params: Record<string, string>;
}

export function aliasPages(tools: readonly ToolDef[]): AliasPage[] {
  return tools.flatMap((tool) =>
    tool.aliases.map((alias) => ({ slug: alias.slug, tool: tool.slug, mode: alias.mode, params: alias.params ?? {} })),
  );
}

/** Same shape as the server's 308 redirect: `{base}/<tool>?mode=<mode>&<params>`. */
export function aliasTarget(base: string, alias: Omit<AliasPage, 'slug'>): string {
  const query = new URLSearchParams({ mode: alias.mode, ...alias.params });
  return `${base}/${alias.tool}?${query.toString()}`;
}

export function toSearchEntry(
  tool: ToolDef,
  text: { name: string; description: string; category: string; modes?: string[] },
): SearchEntry {
  return {
    slug: tool.slug,
    name: text.name,
    description: text.description,
    category: text.category,
    keywords: [...tool.keywords],
    modes: text.modes ?? tool.modes.map((mode) => mode.title),
    aliases: tool.aliases.map((alias) => alias.slug),
    serverOnly: isServerOnly(tool),
  };
}

export function toolsByCategory(
  tools: readonly ToolDef[],
  nameOf: (tool: ToolDef) => string,
  locale = 'en',
): Array<{ category: Category; tools: ToolDef[] }> {
  return CATEGORY_ORDER.map((category) => ({
    category,
    tools: tools
      .filter((tool) => tool.category === category)
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), locale)),
  })).filter((group) => group.tools.length > 0);
}
