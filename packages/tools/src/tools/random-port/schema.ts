import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const port = (fallback: number) =>
  v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65_535)), fallback);

export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({ min: port(1024), max: port(65_535) }),
  output: v.object({ port: v.number() }),
  runsOn: 'browser',
  persistFields: ['min', 'max'],
  ui: { run: 'submit' },
  example: { min: 8000, max: 8999 },
});

export const randomPortSpec = defineToolSpec({
  slug: 'random-port',
  name: 'Random port',
  description: 'Pick one random port number from a range, 1024 to 65535 unless you narrow it.',
  category: 'network',
  keywords: ['random', 'port', 'tcp', 'udp', 'network', 'generator'],
  aliases: [{ slug: 'random-port-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
