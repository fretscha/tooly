import { registry } from '@tooly/tools';
import { defineMode, defineTool } from '@tooly/tools/contract';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { formModel } from './formModel.ts';
import { formMessages } from './i18n.ts';
import { toolUiMeta } from './toolMeta.ts';

const dns = registry.getTool('dns-lookup');
if (!dns) throw new Error('registry has no dns-lookup');

const secretServer = defineTool({
  slug: 'zz-secret-server',
  name: 'Secret server',
  description: '',
  category: 'crypto',
  keywords: [],
  aliases: [],
  modes: [
    defineMode({
      id: 'sign',
      title: 'Sign',
      input: v.object({ key: v.pipe(v.string(), v.maxLength(100)) }),
      output: v.object({ text: v.string() }),
      run: () => ({ text: '' }),
      example: { key: 'k' },
      runsOn: 'server',
      secret: true,
    }),
  ],
});

describe('toolUiMeta', () => {
  it("describes each server mode's form, computed from the manifest at build time", () => {
    const [lookup] = toolUiMeta(dns, 'en').serverModes;
    const mode = dns.modes[0];
    if (!mode) throw new Error('dns-lookup has no mode');
    expect(lookup?.form).toEqual(formModel('dns-lookup', mode));
    expect(lookup).toMatchObject({ secret: false, persistFields: [], urlFields: ['name', 'types'] });
  });

  it('gives a secret server mode no URL or stored fields', () => {
    const [sign] = toolUiMeta(secretServer, 'en').serverModes;
    expect(sign).toMatchObject({ secret: true, urlFields: [], persistFields: [] });
    expect(sign?.form.run).toBe('submit');
  });

  it("passes the tool's form messages of the page's locale", () => {
    expect(toolUiMeta(dns, 'de').labels).toEqual(formMessages('dns-lookup', 'de'));
  });
});

describe('formMessages', () => {
  const message =
    (en: string, de: string) =>
    (_inputs?: Record<string, never>, options?: { locale?: string }): string =>
      options?.locale === 'de' ? de : en;
  const source = {
    tool_my_tool_name: message('My tool', 'Mein Werkzeug'),
    tool_my_tool_field_text: message('Text', 'Text (de)'),
    tool_my_tool_out_lines: message('Lines', 'Zeilen'),
    tool_my_tool_option_hash_md5: message('MD5', 'MD5 (de)'),
    tool_my_tool_extra_field_x: message('x', 'x'),
    tool_other_field_text: message('Other', 'Andere'),
    tool_my_tool_field_broken: 'not a message',
  };

  it("returns only the tool's field, output and option messages, in the given locale", () => {
    expect(formMessages('my-tool', 'de', source)).toEqual({
      tool_my_tool_field_text: 'Text (de)',
      tool_my_tool_out_lines: 'Zeilen',
      tool_my_tool_option_hash_md5: 'MD5 (de)',
    });
    expect(formMessages('my-tool', 'en', source)['tool_my_tool_out_lines']).toBe('Lines');
  });
});
