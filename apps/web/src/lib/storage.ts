import * as v from 'valibot';
import { logWarning } from './log.ts';

/** Every key this app writes starts with this, so export/import can find them without touching other sites' data. */
export const STORAGE_PREFIX = 'tooly:';

/**
 * The only module allowed to touch localStorage (enforced by ESLint). Every access is wrapped: private mode,
 * blocked third-party storage and quota errors throw from the getter itself, not only from the methods.
 */
function storage(): Storage | undefined {
  // Pages are prerendered in Node, which has no window; touching its experimental localStorage only warns.
  if (typeof window === 'undefined') return undefined;
  try {
    return globalThis.localStorage;
  } catch (error) {
    logWarning('storage', 'localStorage is unavailable', error);
    return undefined;
  }
}

export function readStored<T>(key: string, schema: v.GenericSchema<unknown, T>, fallback: T): T {
  try {
    const raw = storage()?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const result = v.safeParse(schema, JSON.parse(raw));
    return result.success ? result.output : fallback;
  } catch (error) {
    logWarning('readStored', `ignoring unreadable value for ${key}`, error);
    return fallback;
  }
}

export function writeStored(key: string, value: unknown): boolean {
  try {
    const target = storage();
    if (!target) return false;
    const text = JSON.stringify(value) as string | undefined;
    // JSON.stringify(undefined) is undefined; storing the string "undefined" would never parse back.
    if (text === undefined) return false;
    target.setItem(key, text);
    return true;
  } catch (error) {
    logWarning('writeStored', `could not store ${key}`, error);
    return false;
  }
}

export function removeStored(key: string): boolean {
  try {
    const target = storage();
    if (!target) return false;
    target.removeItem(key);
    return true;
  } catch (error) {
    logWarning('removeStored', `could not remove ${key}`, error);
    return false;
  }
}

export function listStoredKeys(prefix: string = STORAGE_PREFIX): string[] {
  try {
    const target = storage();
    if (!target) return [];
    const keys: string[] = [];
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys.sort();
  } catch (error) {
    logWarning('listStoredKeys', 'could not list keys', error);
    return [];
  }
}
