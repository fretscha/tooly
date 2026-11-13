import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { bytes } from './contract.ts';
import { describeIssue, issueField, summarizeIssue } from './issues.ts';

const MARKER = 'MARKER-91c2';

const schema = v.object({
  text: v.pipe(v.string(), v.maxLength(3)),
  count: v.pipe(v.number(), v.integer(), v.maxValue(10)),
  codec: v.picklist(['base64', 'url']),
  payload: v.record(v.string(), v.unknown()),
  nested: v.object({ name: v.string() }),
  file: v.pipe(
    bytes(),
    v.check((data) => data.length <= 2, 'The file must not be larger than 2 bytes.'),
  ),
  pattern: v.pipe(v.string(), v.regex(/^a+$/)),
  custom: v.pipe(
    v.string(),
    v.check((s) => s === 'ok'),
  ),
});

const issuesFor = (input: Record<string, unknown>) => {
  const result = v.safeParse(schema, {
    text: 'abc',
    count: 1,
    codec: 'url',
    payload: {},
    nested: { name: 'n' },
    file: new Uint8Array(1),
    pattern: 'a',
    custom: 'ok',
    ...input,
  });
  if (result.success) throw new Error('expected a validation failure');
  return result.issues;
};

describe('describeIssue', () => {
  it.each([
    ['text', { text: `${MARKER}-long` }, 'expected length <=3'],
    ['text', { text: 5 }, 'expected a string'],
    ['count', { count: MARKER }, 'expected a number'],
    ['count', { count: 99 }, 'expected value <=10'],
    ['codec', { codec: MARKER }, 'expected ("base64" | "url")'],
    ['payload', { payload: `${MARKER}-as-string` }, 'expected an object'],
    ['nested.name', { nested: { name: [MARKER] } }, 'expected a string'],
    ['file', { file: new Uint8Array(3) }, 'The file must not be larger than 2 bytes.'],
    ['pattern', { pattern: MARKER }, 'expected /^a+$/'],
    ['custom', { custom: MARKER }, 'invalid value'],
    ['text', { text: undefined }, 'is required'],
  ])('%s: describes %j by the expectation only', (field, input, message) => {
    const [issue] = issuesFor(input);
    expect(issueField(issue)).toBe(field);
    expect(describeIssue(issue)).toBe(message);
    expect(describeIssue(issue)).not.toContain(MARKER);
  });

  it('lists allowed values when the caller knows them', () => {
    const [issue] = issuesFor({ codec: MARKER });
    expect(describeIssue(issue, ['base64', 'url'])).toBe('expected one of base64, url');
  });

  it('drops a custom message that quotes the input', () => {
    const quoting = v.pipe(
      v.string(),
      v.check(() => false, `bad ${MARKER}`),
    );
    const result = v.safeParse(quoting, MARKER);
    expect(result.success).toBe(false);
    const [issue] = result.issues ?? [];
    expect(issue && describeIssue(issue)).toBe('invalid value');
  });

  it('has no field for a root issue', () => {
    const result = v.safeParse(schema, MARKER);
    const [issue] = result.issues ?? [];
    expect(issue && issueField(issue)).toBeUndefined();
    expect(issue && describeIssue(issue)).toBe('expected an object');
  });
});

describe('summarizeIssue', () => {
  const rules = v.object({
    n: v.pipe(v.number(), v.maxValue(8)),
    c: v.picklist(['a', 'b']),
    t: v.pipe(v.string(), v.maxLength(3)),
    r: v.pipe(v.string(), v.regex(/^a+$/)),
  });
  const base = { n: 1, c: 'a', t: '', r: 'a' };
  const first = (input: unknown, allowed?: readonly string[]) => {
    const issue = v.safeParse(rules, input).issues?.[0];
    if (!issue) throw new Error('expected a validation failure');
    return summarizeIssue(issue, allowed);
  };

  it('classifies the rule and the schema-side expectation', () => {
    expect(first({ ...base, n: undefined })).toMatchObject({ rule: 'required' });
    expect(first({ ...base, n: 'x' })).toMatchObject({ rule: 'type', expected: 'a number' });
    expect(first({ ...base, n: 9 })).toMatchObject({ rule: 'value', expected: '<=8' });
    expect(first({ ...base, c: 'z' })).toMatchObject({
      rule: 'one-of',
      expected: 'a, b',
      message: 'expected ("a" | "b")',
    });
    expect(first({ ...base, c: 'z' }, ['a', 'b'])).toMatchObject({ rule: 'one-of', expected: 'a, b' });
    expect(first({ ...base, t: 'toolong' })).toMatchObject({ rule: 'length', expected: '<=3' });
    expect(first({ ...base, r: 'b' })).toMatchObject({ rule: 'format', expected: '/^a+$/' });
  });

  it('reports an author message as custom and a check without any message as a generic format failure', () => {
    const summarize = (schema: v.GenericSchema, input: unknown) => {
      const issue = v.safeParse(schema, input).issues?.[0];
      if (!issue) throw new Error('expected a validation failure');
      return summarizeIssue(issue);
    };
    const authored = v.pipe(
      v.string(),
      v.check(() => false, 'Static text.'),
    );
    expect(summarize(authored, 'zzz')).toEqual({ rule: 'custom', message: 'Static text.' });
    const bare = v.pipe(
      v.string(),
      v.check(() => false),
    );
    expect(summarize(bare, 'zzz')).toEqual({ rule: 'format', message: 'invalid value' });
    expect(summarize(v.pipe(v.number(), v.integer()), 1.5)).toEqual({ rule: 'format', message: 'invalid value' });
  });

  it('keeps a picklist value that contains a quote readable', () => {
    const issue = v.safeParse(v.picklist(['a', 'b"c']), 'z').issues?.[0];
    expect(issue && summarizeIssue(issue).expected).toBe('a, b"c');
  });

  it('never contains the received value', () => {
    for (const input of [
      { ...base, t: MARKER },
      { ...base, n: MARKER },
      { ...base, c: MARKER },
      { ...base, r: MARKER },
    ]) {
      expect(JSON.stringify(first(input))).not.toContain(MARKER);
    }
  });
});
