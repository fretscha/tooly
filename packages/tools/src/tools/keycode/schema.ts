import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const watchModeSpec = defineModeSpec({
  id: 'watch',
  title: 'Key codes',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page listens to the keyboard of the person in front of it; there is no input to send, so a request would
  // have nothing to compute.
  api: false,
  example: {},
});

export const keycodeSpec = defineToolSpec({
  slug: 'keycode',
  name: 'Key codes',
  description: 'Show the key, code and legacy key code that the keyboard reports for each key pressed.',
  category: 'web',
  keywords: ['keycode', 'key code', 'keyboard', 'event', 'key', 'code', 'which'],
  aliases: [{ slug: 'keycode-info', mode: 'watch' }],
  modes: [watchModeSpec],
});
