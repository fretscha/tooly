import * as v from 'valibot';
import { failure, type RunFailure } from './runResult.ts';

type Issue = v.BaseIssue<unknown>;

function fieldOf(issue: Issue): string | undefined {
  const keys = (issue.path ?? []).map((item) => String(item.key));
  return keys.length > 0 ? keys.join('.') : undefined;
}

/**
 * valibot's default messages end in "but received <value>", which can quote a secret or a megabyte of text.
 * The message is rebuilt from what the schema expected; a custom message from a manifest (it never contains the
 * input) is kept as written.
 */
function messageOf(issue: Issue): string {
  if (issue.expected !== null)
    return `Invalid ${issue.kind === 'schema' ? 'type' : issue.type}: expected ${issue.expected}`;
  if (!issue.message.includes(issue.received)) return issue.message;
  return 'Invalid value';
}

export function validateInput(schema: v.GenericSchema, raw: unknown): { ok: true; value: unknown } | RunFailure {
  const result = v.safeParse(schema, raw);
  if (result.success) return { ok: true, value: result.output };
  const [issue] = result.issues;
  return failure('invalid-input', messageOf(issue), fieldOf(issue));
}
