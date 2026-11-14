import { entropyToMnemonic, generateMnemonic, mnemonicToEntropy } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { bip39Spec as spec, fromEntropyModeSpec, generateModeSpec, toEntropyModeSpec } from './schema.ts';

export const bip39Tool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => generateMnemonic(input, deps)),
  withRun(fromEntropyModeSpec, async (input) => ({ mnemonic: await entropyToMnemonic(input) })),
  withRun(toEntropyModeSpec, async (input) => ({ entropy: await mnemonicToEntropy(input) })),
]);
