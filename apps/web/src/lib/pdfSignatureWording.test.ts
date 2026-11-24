import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCALES } from './locale.ts';

// "Intact" means the signed bytes match and the signature matches them under the key that came with it. Words such as
// "valid", "gültig" or "verified" read as a legal or trust verdict, which the tool does not give. The only phrases kept
// name a certificate's own validity dates, the API's status code `signature-invalid` or the name of the PDF profile for
// long-term validation (LTV), and are listed here.
const KEPT: Record<string, string[]> = {
  en: ['Valid from (UTC)', 'Valid to (UTC)', 'signature-invalid', 'long-term validation (LTV)'],
  de: ['Gültig ab (UTC)', 'Gültig bis (UTC)', 'Gültigkeitszeitraum', 'signature-invalid', 'Langzeitvalidierung (LTV)'],
};

const catalogue = (locale: string): Record<string, string> =>
  JSON.parse(readFileSync(`${import.meta.dirname}/../../messages/${locale}.json`, 'utf8')) as Record<string, string>;

describe('pdf-signature wording', () => {
  for (const locale of LOCALES) {
    it(`claims no validity or verification in ${locale}.json beyond the kept phrases`, () => {
      const texts = Object.entries(catalogue(locale)).filter(([key]) => key.startsWith('tool_pdf_signature_'));
      expect(texts.length).toBeGreaterThan(30);
      const offending = texts
        .map(([key, text]) => [key, (KEPT[locale] ?? []).reduce((rest, phrase) => rest.replaceAll(phrase, ''), text)])
        .filter(([, rest]) => /valid|gültig|verif/i.test(rest ?? ''))
        .map(([key]) => key);
      expect(offending).toEqual([]);
    });
  }
});
