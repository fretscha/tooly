import { entropyToMnemonic as libEntropyToMnemonic, mnemonicToEntropy as libMnemonicToEntropy } from '@scure/bip39';
import { ToolError } from '../errors.ts';
import { encodeBytes, hexToBytes } from '../crypto/encoding.ts';

export type Bip39Language =
  | 'english'
  | 'czech'
  | 'french'
  | 'italian'
  | 'japanese'
  | 'korean'
  | 'portuguese'
  | 'simplified-chinese'
  | 'spanish'
  | 'traditional-chinese';

export interface Bip39Source {
  randomBytes(length: number): Uint8Array;
}

// One dynamic import per language so a bundler gives each list its own chunk and only the chosen one is fetched.
const LOADERS: Record<Bip39Language, () => Promise<readonly string[]>> = {
  english: async () => (await import('@scure/bip39/wordlists/english.js')).wordlist,
  czech: async () => (await import('@scure/bip39/wordlists/czech.js')).wordlist,
  french: async () => (await import('@scure/bip39/wordlists/french.js')).wordlist,
  italian: async () => (await import('@scure/bip39/wordlists/italian.js')).wordlist,
  japanese: async () => (await import('@scure/bip39/wordlists/japanese.js')).wordlist,
  korean: async () => (await import('@scure/bip39/wordlists/korean.js')).wordlist,
  portuguese: async () => (await import('@scure/bip39/wordlists/portuguese.js')).wordlist,
  'simplified-chinese': async () => (await import('@scure/bip39/wordlists/simplified-chinese.js')).wordlist,
  spanish: async () => (await import('@scure/bip39/wordlists/spanish.js')).wordlist,
  'traditional-chinese': async () => (await import('@scure/bip39/wordlists/traditional-chinese.js')).wordlist,
};

const WORD_COUNTS = [12, 15, 18, 21, 24];
const COUNTS_TEXT = '12, 15, 18, 21 or 24';
const ENTROPY_BYTES = [16, 20, 24, 28, 32];

// The Japanese standard separates words with an ideographic space; every other language uses an ASCII space.
const separator = (language: Bip39Language): string => (language === 'japanese' ? '　' : ' ');

function invalidMnemonic(message: string, cause?: unknown): ToolError {
  // Messages state a position or a rule, never a word: the mnemonic is the secret itself.
  return new ToolError(
    'invalid-mnemonic',
    message,
    cause === undefined ? { field: 'mnemonic' } : { field: 'mnemonic', cause },
  );
}

export async function entropyToMnemonic(input: { entropy: string; language: Bip39Language }): Promise<string> {
  const bytes = hexToBytes(input.entropy, 'entropy');
  if (!ENTROPY_BYTES.includes(bytes.length)) {
    throw new ToolError('invalid-entropy', 'The entropy must be 16, 20, 24, 28 or 32 bytes (32 to 64 hex digits).', {
      field: 'entropy',
    });
  }
  const wordlist = [...(await LOADERS[input.language]())];
  return libEntropyToMnemonic(bytes, wordlist).split(' ').join(separator(input.language));
}

export async function mnemonicToEntropy(input: { mnemonic: string; language: Bip39Language }): Promise<string> {
  const words = input.mnemonic.normalize('NFKD').toLowerCase().split(/\s+/u).filter(Boolean);
  if (!WORD_COUNTS.includes(words.length)) {
    throw invalidMnemonic(`A mnemonic has ${COUNTS_TEXT} words.`);
  }
  const wordlist = [...(await LOADERS[input.language]())];
  const known = new Set(wordlist.map((word) => word.normalize('NFKD')));
  const unknown = words.findIndex((word) => !known.has(word));
  if (unknown !== -1) {
    throw invalidMnemonic(
      `The mnemonic is not valid: word ${String(unknown + 1)} is not in the ${input.language} word list.`,
    );
  }
  try {
    return encodeBytes(libMnemonicToEntropy(words.join(' '), wordlist), 'hex');
  } catch (cause) {
    // Every word is known, so the only failure left is the checksum.
    throw invalidMnemonic('The checksum does not match: a word is wrong or out of order.', cause);
  }
}

export async function generateMnemonic(
  input: { words: number; language: Bip39Language },
  source: Bip39Source,
): Promise<{ mnemonic: string; entropy: string }> {
  if (!WORD_COUNTS.includes(input.words)) {
    throw new ToolError('invalid-words', `The word count must be ${COUNTS_TEXT}.`, { field: 'words' });
  }
  // Built from the injected bytes, never the library's own generator, so fixed deps give a fixed mnemonic.
  const entropy = encodeBytes(source.randomBytes((input.words * 4) / 3), 'hex');
  return { mnemonic: await entropyToMnemonic({ entropy, language: input.language }), entropy };
}
