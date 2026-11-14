import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Mirrors Bip39Language in core; kept here because a schema file may not import values from core.
export const LANGUAGES = [
  'english',
  'czech',
  'french',
  'italian',
  'japanese',
  'korean',
  'portuguese',
  'simplified-chinese',
  'spanish',
  'traditional-chinese',
] as const;

const language = v.optional(v.picklist(LANGUAGES), 'english');

// A mnemonic and the entropy behind it are the wallet secret itself, so every mode is secret with no urlFields or
// persistFields. The mnemonic field is not a secret widget: the words must stay readable to be checked against paper.
export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    words: v.optional(v.pipe(v.number(), v.integer(), v.minValue(12), v.maxValue(24), v.multipleOf(3)), 12),
    language,
  }),
  output: v.object({ mnemonic: v.string(), entropy: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: { words: 12, language: 'english' },
});

export const fromEntropyModeSpec = defineModeSpec({
  id: 'from-entropy',
  title: 'From entropy',
  input: v.object({ entropy: v.pipe(v.string(), v.maxLength(64)), language }),
  output: v.object({ mnemonic: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: { entropy: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', language: 'english' },
});

export const toEntropyModeSpec = defineModeSpec({
  id: 'to-entropy',
  title: 'To entropy',
  input: v.object({ mnemonic: v.pipe(v.string(), v.maxLength(1_000)), language }),
  output: v.object({ entropy: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: {
    mnemonic: 'legal winner thank year wave sausage worth useful legal winner thank yellow',
    language: 'english',
  },
});

export const bip39Spec = defineToolSpec({
  slug: 'bip39',
  name: 'BIP39 mnemonics',
  description:
    'Generate a BIP39 recovery phrase, or convert between a phrase and its entropy as hex. Ten word lists; 12 to 24 words.',
  category: 'crypto',
  keywords: ['bip39', 'mnemonic', 'seed phrase', 'recovery phrase', 'entropy', 'wallet', 'bitcoin', 'words'],
  aliases: [{ slug: 'bip39-generator', mode: 'generate' }],
  modes: [generateModeSpec, fromEntropyModeSpec, toEntropyModeSpec],
});
