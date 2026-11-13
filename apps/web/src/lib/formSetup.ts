import type { ModeSpec, ToolSpec } from '@tooly/tools/contract';
import * as v from 'valibot';
import type { ServerModeInfo, ToolUiMeta } from '../tools/types.ts';
import { formInputSchema, formModel, type FormField, type FormModel } from './formModel.ts';

/** What the generic form UI runs on: a spec-like tool for the session and the form of each mode, in tab order. */
export interface FormSetup {
  tool: Pick<ToolSpec, 'slug' | 'modes'>;
  forms: Record<string, FormModel>;
}

/**
 * A server mode as the session needs it, built from build-time metadata only: the browser never loads a server
 * tool's spec. Its input schema is rebuilt from the form, so URL and stored values are still checked before use.
 */
function serverModeSpec(info: ServerModeInfo, form: FormModel): ModeSpec {
  return {
    id: info.id,
    title: info.title,
    runsOn: 'server',
    input: formInputSchema(form),
    output: v.unknown(),
    example: info.example,
    api: info.api,
    secret: info.secret,
    urlFields: info.urlFields,
    persistFields: info.persistFields,
  };
}

/** Throws when a browser mode has no spec or a schema the form cannot render (the caller shows a load error). */
export function formSetup(meta: ToolUiMeta, spec: Pick<ToolSpec, 'modes'> | undefined): FormSetup {
  const modes: ModeSpec[] = [];
  const forms: Record<string, FormModel> = {};
  for (const { id, runsOn } of meta.modes) {
    if (runsOn === 'server') {
      const info = meta.serverModes.find((mode) => mode.id === id);
      if (!info) throw new Error(`${meta.slug}/${id}: no build-time metadata for this server mode`);
      if (!info.form) throw new Error(`${meta.slug}/${id}: no form in the build-time metadata (a custom-UI tool?)`);
      modes.push(serverModeSpec(info, info.form));
      forms[id] = info.form;
      continue;
    }
    const mode = spec?.modes.find((candidate) => candidate.id === id);
    if (!mode) throw new Error(`${meta.slug}/${id}: the spec has no such browser mode`);
    modes.push(mode);
    forms[id] = formModel(meta.slug, mode);
  }
  return { tool: { slug: meta.slug, modes }, forms };
}

export type FormValues = Record<string, unknown>;

function emptyValue(field: FormField): unknown {
  switch (field.kind) {
    case 'number':
    case 'file':
      return undefined;
    case 'boolean':
      return false;
    case 'multi-select':
      return [];
    case 'select':
      // A required choice starts on its first option, which is what the select shows; an optional one starts empty.
      return field.required ? (field.options?.[0] ?? '') : '';
    default:
      return '';
  }
}

/** Start values of a form: the session's (URL, storage) first, then schema defaults, then an empty control. */
export function initialValues(form: FormModel, fromSession: FormValues): FormValues {
  const values: FormValues = {};
  for (const field of form.fields) {
    const value = Object.hasOwn(fromSession, field.name) ? fromSession[field.name] : field.default;
    values[field.name] = value ?? emptyValue(field);
  }
  return values;
}

/** True for a value that counts as "not entered" in a control of this kind. */
function isBlank(field: FormField, value: unknown): boolean {
  if (value === undefined) return true;
  return (field.kind === 'select' || ['text', 'textarea', 'secret'].includes(field.kind)) && value === '';
}

/**
 * The run input: blank optional fields without a default are left out, so the schema applies its own rule instead
 * of receiving an empty string or an empty choice.
 */
export function formInput(form: FormModel, values: FormValues): FormValues {
  const input: FormValues = {};
  for (const field of form.fields) {
    const value = values[field.name];
    if (value === undefined) continue;
    if (!field.required && field.default === undefined && isBlank(field, value)) continue;
    input[field.name] = value;
  }
  return input;
}

/** A live form waits until every required text, number and file field has a value. */
export function isIncomplete(form: FormModel, values: FormValues): boolean {
  return form.fields.some((field) => field.required && isBlank(field, values[field.name]));
}

/** What may reach the URL and storage: never a secret field or a file, whatever the mode declares. */
export function syncableValues(form: FormModel, values: FormValues): FormValues {
  const result: FormValues = {};
  for (const field of form.fields)
    if (field.kind !== 'secret' && field.kind !== 'file') result[field.name] = values[field.name];
  return result;
}
