import * as v from 'valibot';

/**
 * One wording for validation failures on every surface (HTTP API, CLI, web app). valibot's own messages end in
 * `but received <value>`, and a request can carry key material or a megabyte of text in any field, so messages are
 * built from what the schema expected, never from what was received.
 */

type Issue = v.BaseIssue<unknown>;

const SCHEMA_NOUNS: Record<string, string> = {
  string: 'a string',
  number: 'a number',
  boolean: 'a boolean',
  array: 'a list',
  object: 'an object',
  record: 'an object',
  bigint: 'an integer',
};

/** A custom check's message is the schema author's static text, unless it is valibot's default, which quotes the input. */
function authorMessage(issue: Issue): string | undefined {
  if (issue.message.startsWith('Invalid input') || issue.message.includes(issue.received)) return undefined;
  const input = issue.input;
  const shown = typeof input === 'string' || typeof input === 'number' ? String(input) : '';
  return shown !== '' && issue.message.includes(shown) ? undefined : issue.message;
}

/** Dotted path of the field an issue is about (`nested.name`, `items.3`); undefined for the input as a whole. */
export function issueField(issue: Issue): string | undefined {
  return v.getDotPath(issue) ?? undefined;
}

/**
 * Message for one issue, from structured data only. `allowed` lists a picklist's values in plain words when the
 * caller has them (the CLI does); without it the schema's own expectation is shown (`("base64" | "url")`).
 */
export function describeIssue(issue: Issue, allowed?: readonly string[]): string {
  if (issue.kind === 'schema' && issue.input === undefined) return 'is required';
  if (issue.type === 'picklist' && allowed) return `expected one of ${allowed.join(', ')}`;
  if (issue.kind === 'schema') {
    return `expected ${SCHEMA_NOUNS[issue.type] ?? issue.expected ?? 'a different value'}`;
  }
  if (issue.kind === 'validation' && issue.expected !== null) {
    if (issue.type.endsWith('length') || issue.type === 'length') return `expected length ${issue.expected}`;
    if (issue.type.endsWith('value') || issue.type === 'value') return `expected value ${issue.expected}`;
    return `expected ${issue.expected}`;
  }
  return authorMessage(issue) ?? 'invalid value';
}
