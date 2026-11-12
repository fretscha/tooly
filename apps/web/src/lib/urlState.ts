import type * as v from 'valibot';
import { fieldDefaults } from './modeFields.ts';

/**
 * Shareable tool state in the query string. Only a mode's declared `urlFields` are read or written, a secret mode
 * writes nothing at all, and the URL is updated with replaceState so typing never adds history entries.
 */

/** A ModeDef satisfies this; server modes pass plain metadata with explicit defaults instead of a schema. */
export interface UrlStateMode {
  id: string;
  secret?: boolean | undefined;
  urlFields?: string[] | undefined;
  input?: v.GenericSchema | undefined;
  defaults?: Record<string, unknown> | undefined;
}

export const MAX_URL_VALUE_LENGTH = 200;

export function readUrlState(mode: UrlStateMode, params: URLSearchParams): Record<string, string> {
  const state: Record<string, string> = {};
  if (mode.secret) return state;
  for (const field of mode.urlFields ?? []) {
    const value = params.get(field);
    if (value !== null) state[field] = value;
  }
  return state;
}

function serialise(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number'))
    return value.join(',');
  return undefined;
}

export function urlQuery(
  mode: UrlStateMode,
  input: Record<string, unknown>,
  options: { firstModeId?: string } = {},
): string {
  const params = new URLSearchParams();
  if (mode.secret) return '';
  if (options.firstModeId !== undefined && mode.id !== options.firstModeId) params.set('mode', mode.id);
  const defaults = mode.defaults ?? fieldDefaults(mode.input);
  for (const field of mode.urlFields ?? []) {
    const text = serialise(input[field]);
    // Empty values carry no state; long ones would make shared URLs unwieldy (and may be pasted content).
    if (text === undefined || text === '' || text.length > MAX_URL_VALUE_LENGTH) continue;
    if (Object.hasOwn(defaults, field) && serialise(defaults[field]) === text) continue;
    params.set(field, text);
  }
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Replaces the whole query string (other parameters are dropped) and keeps the path and the hash. */
export function writeUrlState(
  mode: UrlStateMode,
  input: Record<string, unknown>,
  options: { firstModeId?: string } = {},
): void {
  const search = urlQuery(mode, input, options);
  if (location.search === search) return;
  history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
}
