import { defineMode, registry } from '@tooly/tools';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { apiExample, shellQuote } from './apiExample.ts';

function found(tool: string, id: string) {
  const result = registry.getMode(tool, id);
  if (!result) throw new Error(`registry has no mode ${tool}/${id}`);
  return result;
}

describe('shellQuote', () => {
  it("wraps in single quotes and escapes ' as '\\''", () => {
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(shellQuote('$(rm -rf /) `id` "x"')).toBe('\'$(rm -rf /) `id` "x"\'');
  });
});

describe('apiExample', () => {
  it('builds a curl command from mode.example only', () => {
    const { tool, mode } = found('codec', 'encode');
    expect(apiExample(tool, mode, 'https://x.test')).toBe(
      [
        "curl -X POST 'https://x.test/api/v1/codec/encode' \\",
        "  -H 'content-type: application/json' \\",
        "  -H 'authorization: Bearer <YOUR_TOKEN>' \\",
        `  --data '{"codec":"base64","text":"héllo 👋"}'`,
      ].join('\n'),
    );
  });

  it('never contains live input of a secret mode (Review Focus 4)', () => {
    const { tool, mode } = found('jwt', 'sign');
    const text = apiExample(tool, mode, 'https://x.test');
    expect(text).not.toContain('TOPSECRET');
    expect(text).toContain('example-secret-do-not-use');
  });

  it("escapes ' and leaves $(…) inert inside single quotes", () => {
    const { tool } = found('codec', 'encode');
    const evil = defineMode({
      id: 'evil',
      title: 'Evil',
      input: v.object({ text: v.string() }),
      output: v.object({}),
      runsOn: 'browser',
      example: { text: "it's $(touch /tmp/pwned) `id`" },
      run: () => ({}),
    });
    const text = apiExample(tool, evil, "https://x.test'; rm -rf ~; '");
    expect(text).toContain(`--data '{"text":"it'\\''s $(touch /tmp/pwned) \`id\`"}'`);
    expect(text).toContain("curl -X POST 'https://x.test'\\''; rm -rf ~; '\\''/api/v1/codec/evil'");
    // Every single quote in the body is closed, escaped and reopened: the quoted words parse back to the JSON.
    const body = /--data (.*)$/m.exec(text)?.[1] ?? '';
    expect(unquote(body)).toBe(JSON.stringify(evil.example));
  });

  it('uses --data-binary @file with other fields as query parameters for binary input', () => {
    const { tool, mode } = found('file-base64', 'encode');
    expect(apiExample(tool, mode, 'https://x.test')).toBe(
      [
        "curl -X POST 'https://x.test/api/v1/file-base64/encode?mime=image%2Fpng&dataUri=true' \\",
        "  -H 'content-type: application/octet-stream' \\",
        "  -H 'authorization: Bearer <YOUR_TOKEN>' \\",
        '  --data-binary @file',
      ].join('\n'),
    );
  });

  it('writes binary output to a fixed file name', () => {
    const { tool, mode } = found('file-base64', 'decode');
    expect(apiExample(tool, mode, 'https://x.test')).toMatch(/--output decoded\.bin$/);
  });
});

/** Minimal POSIX single-quote parser for the test: 'a'\''b' → a'b. */
function unquote(word: string): string {
  let out = '';
  let i = 0;
  while (i < word.length) {
    if (word[i] === "'") {
      const end = word.indexOf("'", i + 1);
      out += word.slice(i + 1, end);
      i = end + 1;
    } else if (word[i] === '\\') {
      out += word[i + 1] ?? '';
      i += 2;
    } else {
      out += word[i] ?? '';
      i += 1;
    }
  }
  return out;
}
