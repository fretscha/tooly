import { registry } from '@tooly/tools';
import { defineModeSpec } from '@tooly/tools/contract';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { ToolUiMeta } from '../tools/types.ts';
import { formModel, type FormModel } from './formModel.ts';
import { formInput, formSetup, initialValues, isIncomplete, syncableValues } from './formSetup.ts';
import { pickValidFields } from './modeFields.ts';
import { toolUiMeta } from './toolMeta.ts';

const browserMode = defineModeSpec({
  id: 'run',
  title: 'Run',
  runsOn: 'browser',
  example: { text: 'a' },
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(1000)),
    label: v.optional(v.pipe(v.string(), v.maxLength(20))),
    kind: v.optional(v.picklist(['a', 'b'])),
    alg: v.picklist(['x', 'y']),
    count: v.optional(v.pipe(v.number(), v.maxValue(9)), 2),
    key: v.pipe(v.string(), v.maxLength(100)),
    on: v.optional(v.boolean(), false),
    tags: v.optional(v.array(v.picklist(['p', 'q']))),
  }),
  output: v.object({ text: v.string() }),
  ui: { fields: { key: { widget: 'secret' } } },
});
const form: FormModel = formModel('demo', browserMode);

const dns = registry.getTool('dns-lookup');
if (!dns) throw new Error('registry has no dns-lookup');

describe('formSetup', () => {
  it('uses the spec for browser modes and only build-time metadata for server modes', () => {
    // As if dns-lookup had no custom UI, so the page build computes its form.
    const meta = toolUiMeta(dns, 'en', () => false);
    const setup = formSetup(meta, undefined);
    expect(setup.forms['lookup']).toEqual(meta.serverModes[0]?.form);
    const [lookup] = setup.tool.modes;
    expect(lookup).toMatchObject({ id: 'lookup', runsOn: 'server', urlFields: ['name', 'types'], secret: false });
    // URL and stored values of a server mode are still checked against the field bounds.
    expect(
      pickValidFields(lookup?.input, { name: 'x'.repeat(254), types: ['MX', 'BOGUS'] }, ['name', 'types']),
    ).toEqual({});
    expect(pickValidFields(lookup?.input, { name: 'example.com', types: ['MX'] }, ['name', 'types'])).toEqual({
      name: 'example.com',
      types: ['MX'],
    });
  });

  it('refuses a server mode without a build-time form, naming tool and mode', () => {
    expect(() => formSetup(toolUiMeta(dns, 'en'), undefined)).toThrow(/dns-lookup\/lookup: no form/);
  });

  it('takes browser modes from the spec, in tab order', () => {
    const meta: ToolUiMeta = {
      slug: 'demo',
      name: 'Demo',
      serverOnly: false,
      modes: [{ id: 'run', title: 'Run', runsOn: 'browser' }],
      serverModes: [],
      labels: {},
    };
    const setup = formSetup(meta, { modes: [browserMode] });
    expect(setup.tool.modes[0]).toBe(browserMode);
    expect(setup.forms['run']).toEqual(form);
    expect(() => formSetup(meta, undefined)).toThrow(/demo\/run/);
  });
});

describe('form values', () => {
  it('start from the session, then the default, then an empty control', () => {
    expect(initialValues(form, { count: 5 })).toEqual({
      text: '',
      label: '',
      kind: '',
      alg: 'x',
      count: 5,
      key: '',
      on: false,
      tags: [],
    });
  });

  it('leave blank optional fields without a default out of the input', () => {
    const values = initialValues(form, {});
    expect(formInput(form, values)).toEqual({ text: '', alg: 'x', count: 2, key: '', on: false, tags: [] });
    expect(formInput(form, { ...values, label: 'l', kind: 'b' })).toMatchObject({ label: 'l', kind: 'b' });
  });

  it('are incomplete while a required text field is empty', () => {
    const values = initialValues(form, {});
    expect(isIncomplete(form, values)).toBe(true);
    expect(isIncomplete(form, { ...values, text: 't' })).toBe(true);
    expect(isIncomplete(form, { ...values, text: 't', key: 'k' })).toBe(false);
  });

  it('never offer a secret field to the URL or storage', () => {
    expect(syncableValues(form, { ...initialValues(form, {}), key: 'TOPSECRET' })).not.toHaveProperty('key');
  });
});
