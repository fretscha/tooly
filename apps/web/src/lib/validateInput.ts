import { issueField, summarizeIssue } from '@tooly/tools/issues';
import * as v from 'valibot';
import { failure, type RunFailure } from './runResult.ts';

/** The first issue only, worded by the shared builder so no received value (a key, a megabyte of text) is shown. */
export function validateInput(schema: v.GenericSchema, raw: unknown): { ok: true; value: unknown } | RunFailure {
  const result = v.safeParse(schema, raw);
  if (result.success) return { ok: true, value: result.output };
  const [issue] = result.issues;
  const { rule, expected, message } = summarizeIssue(issue);
  return failure('invalid-input', message, issueField(issue), { rule, expected });
}
