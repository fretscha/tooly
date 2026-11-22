import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const searchModeSpec = defineModeSpec({
  id: 'search',
  title: 'Emoji picker',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page filters a list of emoji that it loads for itself and copies to the clipboard of the person in front of
  // it; there is no input to send, so a request would have nothing to compute.
  api: false,
  example: {},
});

export const emojiSpec = defineToolSpec({
  slug: 'emoji',
  name: 'Emoji picker',
  description: 'Find an emoji by name and copy it, with its Unicode code points.',
  category: 'web',
  keywords: ['emoji', 'emoticon', 'unicode', 'smiley', 'symbol', 'picker'],
  aliases: [{ slug: 'emoji-picker', mode: 'search' }],
  modes: [searchModeSpec],
});
