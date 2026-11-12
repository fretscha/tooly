import { registry } from '@tooly/tools';
import type { APIRoute } from 'astro';
import { toSearchEntry } from '../../lib/catalog.ts';
import { categoryLabel, modeTitle, toolDescription, toolName } from '../../lib/i18n.ts';
import { BASE_LOCALE, LOCALES, localeFromParam } from '../../lib/locale.ts';

/**
 * The search index as a static JSON file per locale (/search.json, /de/search.json). The Search island fetches it
 * when it hydrates, so the entries are not inlined into every page.
 */
export function getStaticPaths() {
  return LOCALES.map((locale) => ({ params: { locale: locale === BASE_LOCALE ? undefined : locale } }));
}

export const GET: APIRoute = ({ params }) => {
  const locale = localeFromParam(params['locale']);
  const entries = registry.tools.map((tool) =>
    toSearchEntry(tool, {
      name: toolName(tool, locale),
      description: toolDescription(tool, locale),
      category: categoryLabel(tool.category, locale),
      modes: tool.modes.map((mode) => modeTitle(tool, mode, locale)),
    }),
  );
  return new Response(JSON.stringify(entries), { headers: { 'Content-Type': 'application/json' } });
};
