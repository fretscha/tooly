import { coerceInput, type ModeSpec, type ToolSpec } from '@tooly/tools/contract';
import * as v from 'valibot';
import { pickValidFields } from './modeFields.ts';
import { readStored, writeStored } from './storage.ts';
import { readUrlState } from './urlState.ts';

/**
 * Remembered tool options under `tooly:tool:<slug>`: the last mode and each mode's `persistFields`, nothing else.
 * Secret modes are never stored, not even as the last mode, and stored data is re-validated field by field.
 */

export interface ToolSettings {
  mode?: string;
  fields?: Record<string, Record<string, unknown>>;
}

export interface InitialState {
  mode: string;
  fields: Record<string, Record<string, unknown>>;
}

type ToolLike = Pick<ToolSpec, 'slug' | 'modes'>;

export const SETTINGS_DELAY_MS = 300;

export function toolSettingsKey(slug: string): string {
  return `tooly:tool:${slug}`;
}

const StoredShape = v.object({
  mode: v.optional(v.unknown()),
  fields: v.optional(v.record(v.string(), v.unknown())),
});

function storableMode(tool: ToolLike, id: unknown): ModeSpec | undefined {
  return tool.modes.find((mode) => mode.id === id && !mode.secret);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readToolSettings(tool: ToolLike): ToolSettings {
  const stored = readStored(toolSettingsKey(tool.slug), StoredShape, {});
  const settings: ToolSettings = {};
  if (storableMode(tool, stored.mode)) settings.mode = stored.mode as string;
  const fields: Record<string, Record<string, unknown>> = {};
  for (const [modeId, values] of Object.entries(stored.fields ?? {})) {
    const mode = storableMode(tool, modeId);
    if (!mode || !isRecord(values)) continue;
    const picked = pickValidFields(mode.input, values, mode.persistFields ?? []);
    if (Object.keys(picked).length > 0) fields[modeId] = picked;
  }
  if (Object.keys(fields).length > 0) settings.fields = fields;
  return settings;
}

export interface SettingsWriter {
  (modeId: string, input: Record<string, unknown>): void;
  /** Writes pending values now (the UI is going away). */
  flush(): void;
}

/** Returns a debounced writer; each call replaces the pending values of that mode. */
export function createSettingsWriter(tool: ToolLike, delayMs: number = SETTINGS_DELAY_MS): SettingsWriter {
  const pending = new Map<string, Record<string, unknown>>();
  let lastMode: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (pending.size === 0) return;
    // Re-read so settings written by another tab for other modes are kept.
    const settings = readToolSettings(tool);
    const fields = { ...settings.fields };
    for (const [modeId, input] of pending) {
      const mode = storableMode(tool, modeId);
      if (!mode) continue;
      const picked = pickValidFields(mode.input, input, mode.persistFields ?? []);
      if (Object.keys(picked).length > 0) fields[modeId] = picked;
      else Reflect.deleteProperty(fields, modeId);
    }
    pending.clear();
    const next: ToolSettings = { ...settings };
    if (lastMode !== undefined) next.mode = lastMode;
    if (Object.keys(fields).length > 0) next.fields = fields;
    else delete next.fields;
    writeStored(toolSettingsKey(tool.slug), next);
  };

  const write = (modeId: string, input: Record<string, unknown>): void => {
    if (!storableMode(tool, modeId)) return;
    pending.set(modeId, input);
    lastMode = modeId;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };
  return Object.assign(write, { flush });
}

/**
 * Initial mode and field values on page load: schema defaults are the UI's business; here persisted settings come
 * first and the URL (or an alias redirect) overrides them. Values that fail their field schema are ignored.
 */
export function resolveInitialState(tool: ToolLike, params: URLSearchParams): InitialState {
  const persisted = readToolSettings(tool);
  const first = tool.modes[0];
  const requested = tool.modes.find((mode) => mode.id === params.get('mode'));
  // The first mode is written without mode=…, so its fields alone also select it.
  const fromUrl = requested ?? (first && Object.keys(readUrlState(first, params)).length > 0 ? first : undefined);
  const mode = fromUrl?.id ?? persisted.mode ?? first?.id ?? '';
  const fields: Record<string, Record<string, unknown>> = { ...persisted.fields };
  if (fromUrl) {
    const coerced = coerceInput(fromUrl, readUrlState(fromUrl, params));
    const picked = pickValidFields(fromUrl.input, coerced, fromUrl.urlFields ?? []);
    if (Object.keys(picked).length > 0) fields[fromUrl.id] = { ...fields[fromUrl.id], ...picked };
  }
  return { mode, fields };
}
