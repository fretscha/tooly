import * as v from 'valibot';

/**
 * One wording for validation failures on every surface (HTTP API, CLI, web app). valibot's own messages end in
 * `but received <value>`, and a request can carry key material or a megabyte of text in any field, so messages are
 * built from what the schema expected, never from what was received.
 */

type Issue = v.BaseIssue<unknown>;

export const SCHEMA_NOUNS: Record<string, string> = {
  string: 'a string',
  number: 'a number',
  boolean: 'a boolean',
  array: 'a list',
  object: 'an object',
  record: 'an object',
  bigint: 'an integer',
};

/**
 * A custom check's message is the schema author's static text, unless it is valibot's default, which quotes the
 * input.
 */
function authorMessage(issue: Issue): string | undefined {
  if (issue.message.startsWith('Invalid input') || issue.message.includes(issue.received)) return undefined;
  const input = issue.input;
  const shown = typeof input === 'string' || typeof input === 'number' ? String(input) : '';
  return shown !== '' && issue.message.includes(shown) ? undefined : issue.message;
}

/**
 * valibot renders a picklist's options as `("a" | "b")` and keeps no list. Reading them back from that schema-side
 * string gives a UI plain values; anything not shaped like that stays as valibot wrote it.
 */
function listedValues(expected: string | null): string | undefined {
  if (expected === null) return undefined;
  if (!expected.startsWith('("') || !expected.endsWith('")')) return expected;
  return expected.slice(2, -2).split('" | "').join(', ');
}

/** Dotted path of the field an issue is about (`nested.name`, `items.3`); undefined for the input as a whole. */
export function issueField(issue: Issue): string | undefined {
  return v.getDotPath(issue) ?? undefined;
}

export type IssueRule = 'required' | 'type' | 'one-of' | 'length' | 'value' | 'format' | 'custom';

/** `rule` and `expected` let a UI word the failure in its own language; `message` is the English wording. */
export interface IssueSummary {
  rule: IssueRule;
  expected?: string;
  message: string;
}

/**
 * Structured description of one issue, from the schema only. `allowed` lists a picklist's values in plain words when
 * the caller has them (the CLI does); without it the schema's own expectation is shown (`("base64" | "url")`).
 * `expected` never contains anything from the received input.
 */
export function summarizeIssue(issue: Issue, allowed?: readonly string[]): IssueSummary {
  if (issue.kind === 'schema' && issue.input === undefined) return { rule: 'required', message: 'is required' };
  if (issue.type === 'picklist') {
    const expected = allowed ? allowed.join(', ') : listedValues(issue.expected);
    const message = allowed
      ? `expected one of ${allowed.join(', ')}`
      : `expected ${issue.expected ?? 'a different value'}`;
    return expected === undefined ? { rule: 'one-of', message } : { rule: 'one-of', expected, message };
  }
  if (issue.kind === 'schema') {
    const expected = SCHEMA_NOUNS[issue.type] ?? issue.expected ?? 'a different value';
    return { rule: 'type', expected, message: `expected ${expected}` };
  }
  if (issue.kind === 'validation' && issue.expected !== null) {
    const { expected } = issue;
    if (issue.type.endsWith('length')) return { rule: 'length', expected, message: `expected length ${expected}` };
    if (issue.type.endsWith('value')) return { rule: 'value', expected, message: `expected value ${expected}` };
    return { rule: 'format', expected, message: `expected ${expected}` };
  }
  const authored = authorMessage(issue);
  // Without a static message of the schema author's there is nothing to show but the generic wording; a UI words it
  // itself as an invalid format instead of putting this English text next to its own.
  return authored === undefined ? { rule: 'format', message: 'invalid value' } : { rule: 'custom', message: authored };
}

/** Message for one issue, from structured data only. */
export function describeIssue(issue: Issue, allowed?: readonly string[]): string {
  return summarizeIssue(issue, allowed).message;
}
