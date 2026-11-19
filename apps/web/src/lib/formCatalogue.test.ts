import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { IBAN_ERRORS } from '@tooly/tools/specs/iban';
import { PHONE_TYPES } from '@tooly/tools/specs/phone';
import type { ToolSpec } from '@tooly/tools/contract';
import { describe, expect, it } from 'vitest';
import { formFixtureSpec } from '../components/formFixtures.ts';
import { TOOL_UIS } from '../tools/index.ts';
import { formMessageKeys } from './formModel.ts';
import { formMessages } from './i18n.ts';
import { LOCALES } from './locale.ts';

type Catalogue = Record<string, unknown>;

const catalogues: Record<string, Catalogue> = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    JSON.parse(readFileSync(`${import.meta.dirname}/../../messages/${locale}.json`, 'utf8')) as Catalogue,
  ]),
);

/** Field and output labels a form tool lacks in one catalogue (it also fails for a schema the form cannot render). */
function missingFormMessages(tool: Pick<ToolSpec, 'slug' | 'modes'>, catalogue: Catalogue): string[] {
  const keys = tool.modes.flatMap((mode) => formMessageKeys(tool.slug, mode));
  return [...new Set(keys)].filter((key) => typeof catalogue[key] !== 'string' || catalogue[key] === '');
}

describe('form tool catalogues', () => {
  it('names each missing field or output label', () => {
    const catalogue = { tool_zz_form_field_text: 'Text', tool_zz_form_out_text: '' };
    const missing = missingFormMessages(formFixtureSpec, catalogue);
    expect(missing).toContain('tool_zz_form_field_name');
    expect(missing).toContain('tool_zz_form_out_text');
    expect(missing).toContain('tool_zz_form_out_mime');
    expect(missing).not.toContain('tool_zz_form_field_text');
  });

  // Every tool without its own UI renders through FormTool, so its labels must exist in every locale.
  const formTools = registry.tools.filter((tool) => !Object.hasOwn(TOOL_UIS, tool.slug));
  for (const locale of LOCALES) {
    it(`has every field and output label of every form tool in ${locale}.json`, () => {
      const missing = formTools.flatMap((tool) => missingFormMessages(tool, catalogues[locale] ?? {}));
      expect(missing).toEqual([]);
    });
  }
});

describe('IBAN error labels', () => {
  for (const locale of LOCALES) {
    it(`has a label for each of the ${String(IBAN_ERRORS.length)} error codes in ${locale}.json`, () => {
      const missing = IBAN_ERRORS.map((code) => `tool_iban_value_errors_${code.replaceAll('-', '_')}`).filter(
        (key) => typeof catalogues[locale]?.[key] !== 'string' || catalogues[locale][key] === '',
      );
      expect(missing).toEqual([]);
    });
  }

  it('shows the German label to a German page and the English one to an English page', () => {
    expect(formMessages('iban', 'de')['tool_iban_value_errors_wrong_checksum']).toBe('Falsche IBAN-Prüfsumme');
    expect(formMessages('iban', 'en')['tool_iban_value_errors_wrong_checksum']).toBe('Wrong IBAN checksum');
  });
});

// Read from the output schema, so a format added to the converter fails here until it has a label in every locale.
describe('date-time detected-format labels', () => {
  const output = registry.tools.find((tool) => tool.slug === 'date-time')?.modes.find((mode) => mode.id === 'convert')
    ?.output as unknown as { entries: { detected: { options: string[] } } } | undefined;
  const detected = output?.entries.detected.options ?? [];

  it('reads the formats from the schema', () => {
    expect(detected).toContain('unix-us');
    expect(detected).toContain('now');
  });

  for (const locale of LOCALES) {
    it(`has a label for each of the ${String(detected.length)} detected formats in ${locale}.json`, () => {
      const missing = detected
        .map((format) => `tool_date_time_value_detected_${format.replaceAll('-', '_')}`)
        .filter((key) => typeof catalogues[locale]?.[key] !== 'string' || catalogues[locale][key] === '');
      expect(missing).toEqual([]);
    });
  }

  it('shows the German label to a German page and the English one to an English page', () => {
    expect(formMessages('date-time', 'de')['tool_date_time_value_detected_unix_us']).toBe('Unix-Mikrosekunden');
    expect(formMessages('date-time', 'en')['tool_date_time_value_detected_now']).toBe('Current time (empty value)');
  });
});

// The spec's list equals the core's list, and the core's equals the installed library's own declaration (both checked
// in the tool's and the core's tests), so a type the library adds fails there first and here second.
describe('phone type labels', () => {
  for (const locale of LOCALES) {
    it(`has a label for each of the ${String(PHONE_TYPES.length)} number types in ${locale}.json`, () => {
      const missing = PHONE_TYPES.map((type) => `tool_phone_value_type_${type.replaceAll('-', '_')}`).filter(
        (key) => typeof catalogues[locale]?.[key] !== 'string' || catalogues[locale][key] === '',
      );
      expect(missing).toEqual([]);
    });
  }

  it('shows the German label to a German page and the English one to an English page', () => {
    expect(formMessages('phone', 'de')['tool_phone_value_type_fixed_line_or_mobile']).toBe('Festnetz oder Mobilfunk');
    expect(formMessages('phone', 'en')['tool_phone_value_type_fixed_line_or_mobile']).toBe('Fixed line or mobile');
  });
});
