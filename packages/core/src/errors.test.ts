import { describe, expect, it } from 'vitest';
import { ToolError } from './errors.ts';

describe('ToolError', () => {
  it('carries a stable code and the offending field', () => {
    const e = new ToolError('invalid-base64', 'Input is not valid Base64', { field: 'text' });
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe('invalid-base64');
    expect(e.message).toBe('Input is not valid Base64');
    expect(e.field).toBe('text');
    expect(e.name).toBe('ToolError');
  });

  it('keeps the cause and leaves field undefined when not given', () => {
    const cause = new Error('boom');
    const e = new ToolError('x', 'y', { cause });
    expect(e.cause).toBe(cause);
    expect(e.field).toBeUndefined();
  });
});
