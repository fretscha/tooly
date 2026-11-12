import * as v from 'valibot';
import { logWarning } from './log.ts';
import { STORAGE_PREFIX, listStoredKeys, readStored, removeStored, writeStored } from './storage.ts';

export const MAX_IMPORT_BYTES = 1_048_576;
export const MAX_IMPORT_KEYS = 500;

export type Settings = Record<string, unknown>;
export type ParseResult =
  { ok: true; settings: Settings } | { ok: false; reason: 'too-large' | 'invalid-json' | 'invalid-shape' };

const SettingsSchema = v.pipe(
  v.record(v.pipe(v.string(), v.startsWith(STORAGE_PREFIX)), v.unknown()),
  v.check((record) => Object.keys(record).length <= MAX_IMPORT_KEYS, 'too many keys'),
);

/** Every tooly:* key with its parsed value; values that are not valid JSON are left out. */
export function exportSettings(): Settings {
  const settings: Settings = {};
  for (const key of listStoredKeys(STORAGE_PREFIX)) {
    const value = readStored(key, v.unknown(), undefined);
    if (value !== undefined) settings[key] = value;
  }
  return settings;
}

export function parseSettingsFile(text: string): ParseResult {
  // Bytes, not characters: the limit protects storage, which counts UTF-16 but is usually sized in bytes.
  if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) return { ok: false, reason: 'too-large' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid-shape' };
  // Checked on the raw keys: valibot's record silently drops "__proto__" and similar keys instead of failing,
  // and a file that carries them is not one we exported.
  if (Object.keys(raw).some((key) => !key.startsWith(STORAGE_PREFIX))) return { ok: false, reason: 'invalid-shape' };
  const result = v.safeParse(SettingsSchema, raw);
  return result.success ? { ok: true, settings: result.output } : { ok: false, reason: 'invalid-shape' };
}

/**
 * Replaces every tooly:* key with the imported ones and leaves other keys alone. All or nothing: if a write
 * fails part-way (quota), the previous tooly:* values are put back.
 */
export function importSettings(settings: Settings): boolean {
  const previous = exportSettings();
  const clearAll = (): void => {
    for (const key of listStoredKeys(STORAGE_PREFIX)) removeStored(key);
  };
  clearAll();
  for (const [key, value] of Object.entries(settings)) {
    if (!writeStored(key, value)) {
      logWarning('importSettings', 'a write failed; restoring the previous settings');
      clearAll();
      for (const [oldKey, oldValue] of Object.entries(previous)) writeStored(oldKey, oldValue);
      return false;
    }
  }
  return true;
}
