import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const runModeSpec = defineModeSpec({
  id: 'run',
  title: 'Run',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The mode is the stopwatch itself: the page reads the clock and there is no input to send, so a request would
  // have nothing to compute.
  api: false,
  example: {},
});

export const stopwatchSpec = defineToolSpec({
  slug: 'stopwatch',
  name: 'Stopwatch',
  description: 'Measure elapsed time with start, stop, lap and reset.',
  category: 'time',
  keywords: ['stopwatch', 'chronometer', 'timer', 'lap', 'elapsed'],
  aliases: [{ slug: 'chronometer', mode: 'run' }],
  modes: [runModeSpec],
});
