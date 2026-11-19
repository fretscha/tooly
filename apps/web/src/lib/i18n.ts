import type { Category, ModeDef, ToolDef } from '@tooly/tools';
import { m } from '../paraglide/messages.js';
import { formMessagePrefixes } from './formModel.ts';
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
 *   tool_<slug>_field_<field>, tool_<slug>_out_<field>, tool_<slug>_option_<field>_<value>,
 *   tool_<slug>_value_<field>_<value>   (form UI labels)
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

/**
 * A tool's form labels (field, output and option messages) in one locale, looked up here so the generic form UI gets
 * them as props instead of bundling the whole catalogue to resolve keys at run time.
 */
export function formMessages(
  slug: string,
  locale: Locale,
  source: Readonly<Record<string, unknown>> = m,
): Record<string, string> {
  const prefixes = formMessagePrefixes(slug);
  const result: Record<string, string> = {};
  for (const [key, candidate] of Object.entries(source)) {
    if (typeof candidate !== 'function' || !prefixes.some((prefix) => key.startsWith(prefix))) continue;
    result[key] = (candidate as Message)({}, { locale });
  }
  return result;
}

export function categoryLabel(category: Category, locale: Locale): string {
  const message = lookup(`category_${identifier(category)}`);
  if (!message) throw new Error(`missing message category_${identifier(category)}`);
  return message({}, { locale });
}

export { m };
