import type { ToolDef } from '@tooly/tools';
import { TOOL_UIS } from '../tools/index.ts';
import type { ServerModeInfo, ToolUiMeta } from '../tools/types.ts';
import { isServerOnly } from './catalog.ts';
import { formModel } from './formModel.ts';
import { formMessages, modeTitle, toolName } from './i18n.ts';
import type { Locale } from './locale.ts';
import { fieldDefaults, fieldOptions, fieldSchemas } from './modeFields.ts';

/**
 * Build-time only (Astro frontmatter): turns a manifest into the plain props of the tool page's loader island.
 * Server-side modes are described completely here, because their manifests must not be bundled for the browser.
 */
export function toolUiMeta(
  tool: ToolDef,
  locale: Locale,
  hasCustomUi: (slug: string) => boolean = (slug) => Object.hasOwn(TOOL_UIS, slug),
): ToolUiMeta {
  // Only form tools need a form; a custom UI exists precisely for schemas the form cannot render.
  const formTool = !hasCustomUi(tool.slug);
  const serverModes: ServerModeInfo[] = tool.modes
    .filter((mode) => mode.runsOn === 'server')
    .map((mode) => {
      const options: Record<string, string[]> = {};
      for (const [name, schema] of Object.entries(fieldSchemas(mode.input))) {
        const values = fieldOptions(schema);
        if (values) options[name] = values;
      }
      return {
        id: mode.id,
        runsOn: 'server',
        title: modeTitle(tool, mode, locale),
        api: mode.api !== false,
        secret: mode.secret === true,
        urlFields: mode.secret ? [] : [...(mode.urlFields ?? [])],
        persistFields: mode.secret ? [] : [...(mode.persistFields ?? [])],
        defaults: fieldDefaults(mode.input),
        example: mode.example,
        options,
        ...(formTool ? { form: formModel(tool.slug, mode) } : {}),
      };
    });
  return {
    slug: tool.slug,
    name: toolName(tool, locale),
    serverOnly: isServerOnly(tool),
    modes: tool.modes.map((mode) => ({ id: mode.id, title: modeTitle(tool, mode, locale), runsOn: mode.runsOn })),
    serverModes,
    labels: formMessages(tool.slug, locale),
  };
}
