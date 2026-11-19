import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { IBAN_ERRORS } from '@tooly/tools/specs/iban';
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
