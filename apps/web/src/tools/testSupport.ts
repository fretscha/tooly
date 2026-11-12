import { registry } from '@tooly/tools';
import { toolUiMeta } from '../lib/toolMeta.ts';
import type { Locale } from '../lib/locale.ts';
import type { ToolUiProps } from './types.ts';

/** Props as the loader island passes them, for a page opened with the given query string. */
export function uiProps(slug: string, query = '', locale: Locale = 'en'): ToolUiProps {
  const tool = registry.getTool(slug);
  if (!tool) throw new Error(`registry has no tool ${slug}`);
  const params = new URLSearchParams(query);
  return { tool: toolUiMeta(tool, locale), initialMode: params.get('mode') ?? undefined, initialParams: params };
}
