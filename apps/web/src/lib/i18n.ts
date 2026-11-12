import type { Category, ModeDef, ToolDef } from '@tooly/tools';
import { m } from '../paraglide/messages.js';
import type { Locale } from './locale.ts';

/**
 * Build-time text lookups for pages (Astro frontmatter); islands receive the resulting strings as props, so the
 * browser bundles no message catalogue.
 *
 * Message key convention: Paraglide compiles every key to a JavaScript export, so keys are identifiers in
 * snake_case. Hyphens in slugs and categories become underscores:
 *   tool_<slug>_name, tool_<slug>_description   e.g. tool_file_base64_name
 *   tool_<slug>_mode_<mode id>                  e.g. tool_file_base64_mode_encode
 *   category_<category>                         e.g. category_data_formats
 * A tool without these messages falls back to its manifest text (English).
 */
type Message = (inputs?: Record<string, never>, options?: { locale?: Locale }) => string;

function lookup(key: string): Message | undefined {
  const candidate: unknown = (m as Record<string, unknown>)[key];
  return typeof candidate === 'function' ? (candidate as Message) : undefined;
}

function identifier(value: string): string {
  return value.replaceAll('-', '_');
}

export function toolName(tool: ToolDef, locale: Locale): string {
  return lookup(`tool_${identifier(tool.slug)}_name`)?.({}, { locale }) ?? tool.name;
}

export function toolDescription(tool: ToolDef, locale: Locale): string {
  return lookup(`tool_${identifier(tool.slug)}_description`)?.({}, { locale }) ?? tool.description;
}

export function modeTitle(tool: ToolDef, mode: Pick<ModeDef, 'id' | 'title'>, locale: Locale): string {
  return lookup(`tool_${identifier(tool.slug)}_mode_${identifier(mode.id)}`)?.({}, { locale }) ?? mode.title;
}

export function categoryLabel(category: Category, locale: Locale): string {
  const message = lookup(`category_${identifier(category)}`);
  if (!message) throw new Error(`missing message category_${identifier(category)}`);
  return message({}, { locale });
}

export { m };
