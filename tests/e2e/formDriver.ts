import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolDef } from '@tooly/tools';
import { formLabels, formModel, type FormLabels, type FormModel } from '../../apps/web/src/lib/formModel.ts';
import { drivers, type Driver } from './drivers.ts';

const WEB = join(import.meta.dirname, '..', '..', 'apps', 'web');

/** The English catalogue: these specs run against the server's default locale. */
export const englishMessages = JSON.parse(readFileSync(join(WEB, 'messages', 'en.json'), 'utf8')) as Record<
  string,
  string
>;

const message = (key: string): string => {
  const text = englishMessages[key];
  if (text === undefined) throw new Error(`en.json has no message ${key}`);
  return text;
};

const asText = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

/**
 * Fills the generic form UI (components/FormTool.svelte) from the mode's example, by English label, submits it when
 * the mode runs on a button, and returns the element that must show the output. Fields the example leaves out keep
 * their defaults.
 */
export function formDriver(model: FormModel, labels: FormLabels): Driver {
  return async ({ page, example }) => {
    for (const field of model.fields) {
      if (!Object.hasOwn(example, field.name)) continue;
      const value = example[field.name];
      const label = labels.field(field.name);
      switch (field.kind) {
        case 'boolean':
          await page.getByRole('checkbox', { name: label, exact: true }).setChecked(value === true);
          break;
        case 'select':
          await page.getByLabel(label, { exact: true }).selectOption(asText(value));
          break;
        case 'multi-select': {
          const wanted = Array.isArray(value) ? value.map(String) : [];
          const group = page.getByRole('group', { name: label, exact: true });
          for (const option of field.options ?? []) {
            const box = group.getByRole('checkbox', { name: labels.option(field.name, option), exact: true });
            await box.setChecked(wanted.includes(option));
          }
          break;
        }
        case 'file': {
          // An example that is not bytes would upload an empty file and still "work"; refuse it instead.
          if (!(value instanceof Uint8Array)) throw new Error(`the example of file field "${field.name}" is not bytes`);
          // The drop zone's label also holds its hint, so the input's name only starts with the field label.
          const input = page.locator('#tool-root input[type="file"]').and(page.getByLabel(label));
          await input.setInputFiles({
            name: 'example.bin',
            mimeType: 'application/octet-stream',
            buffer: Buffer.from(value),
          });
          break;
        }
        default:
          await page.getByLabel(label, { exact: true }).fill(asText(value));
      }
    }
    if (model.run === 'submit') await page.getByRole('button', { name: message('ui_run'), exact: true }).click();
    return model.output === 'text'
      ? page.getByLabel(labels.output('text'), { exact: true })
      : page.getByRole('region', { name: message('ui_output'), exact: true });
  };
}

/** A tool with a UI.svelte of its own (an entry in TOOL_UIS) needs a driver in drivers.ts. */
export function hasCustomUi(slug: string): boolean {
  return existsSync(join(WEB, 'src', 'tools', slug, 'UI.svelte'));
}

/** The tool's own driver, or the generic form driver for a tool without its own UI; undefined when one is missing. */
export function driverFor(tool: Pick<ToolDef, 'slug'>): Driver | undefined {
  if (Object.hasOwn(drivers, tool.slug)) return drivers[tool.slug];
  if (hasCustomUi(tool.slug)) return undefined;
  const labels = formLabels(tool.slug, englishMessages);
  return (context) => formDriver(formModel(tool.slug, context.mode), labels)(context);
}
