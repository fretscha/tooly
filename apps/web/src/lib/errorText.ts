import { SCHEMA_NOUNS } from '@tooly/tools/issues';
import { m } from '../paraglide/messages.js';
import type { Locale } from './locale.ts';
import type { RunFailure } from './runResult.ts';

type Options = { locale: Locale };

/** The nouns are the fixed set of SCHEMA_NOUNS; anything else gets a generic text, never English in a German UI. */
function typeText(noun: string, options: Options): string {
  switch (noun) {
    case SCHEMA_NOUNS['string']:
      return m.error_rule_type({ expected: m.error_noun_string({}, options) }, options);
    case SCHEMA_NOUNS['number']:
      return m.error_rule_type({ expected: m.error_noun_number({}, options) }, options);
    case SCHEMA_NOUNS['boolean']:
      return m.error_rule_type({ expected: m.error_noun_boolean({}, options) }, options);
    case SCHEMA_NOUNS['array']:
      return m.error_rule_type({ expected: m.error_noun_list({}, options) }, options);
    case SCHEMA_NOUNS['object']:
      return m.error_rule_type({ expected: m.error_noun_object({}, options) }, options);
    case SCHEMA_NOUNS['bigint']:
      return m.error_rule_type({ expected: m.error_noun_integer({}, options) }, options);
    default:
      return m.error_rule_type_unknown({}, options);
  }
}

/** Localized wording of a validation failure from its rule; undefined when the failure carries none (custom text). */
function ruleText(error: RunFailure, options: Options): string | undefined {
  const expected = error.expected ?? '';
  switch (error.rule) {
    case 'required':
      return m.error_rule_required({}, options);
    case 'type':
      return typeText(expected, options);
    case 'one-of':
      return m.error_rule_one_of({ expected }, options);
    case 'length':
      return m.error_rule_length({ expected }, options);
    case 'value':
      return m.error_rule_value({ expected }, options);
    case 'format':
      return error.expected === undefined
        ? m.error_rule_invalid({}, options)
        : m.error_rule_format({ expected }, options);
    default:
      return undefined;
  }
}

/**
 * Text shown for a failed run. Transport and server conditions get localized fixed text (nothing a server says is
 * shown for them); tool errors and validation messages are the tool's own words, rendered as text by the caller.
 */
export function errorText(error: RunFailure, locale: Locale): string {
  const options = { locale };
  switch (error.code) {
    case 'invalid-input':
      return ruleText(error, options) ?? m.error_invalid_input({ detail: error.message }, options);
    case 'invalid-request':
      return m.error_invalid_request({}, options);
    case 'timeout':
      return m.error_timeout({}, options);
    case 'internal':
      return m.error_internal({}, options);
    case 'network':
      return m.error_network({}, options);
    case 'disabled':
      return m.error_disabled({}, options);
    case 'rate-limited':
      return error.retryAfter === undefined
        ? m.error_rate_limited_soon({}, options)
        : m.error_rate_limited({ seconds: String(error.retryAfter) }, options);
    case 'busy':
      return m.error_busy({}, options);
    case 'forbidden':
      return m.error_forbidden({}, options);
    case 'server-error':
      return m.error_server_error({}, options);
    default:
      return error.message;
  }
}

/** The message for one field, when the failure names that field. */
export function fieldErrorText(error: RunFailure | undefined, field: string, locale: Locale): string | undefined {
  return error && error.field === field ? errorText(error, locale) : undefined;
}

/** The message for the tool-level banner: any failure not shown next to one of the visible fields. */
export function bannerErrorText(
  error: RunFailure | undefined,
  visibleFields: readonly string[],
  locale: Locale,
): string | undefined {
  if (!error) return undefined;
  if (error.field !== undefined && visibleFields.includes(error.field)) return undefined;
  return errorText(error, locale);
}
