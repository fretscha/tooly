import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const showModeSpec = defineModeSpec({
  id: 'show',
  title: 'Screen and system info',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page reads what this browser reports about its own screen and device; a server would only see its own.
  api: false,
  example: {},
});

export const deviceInfoSpec = defineToolSpec({
  slug: 'device-info',
  name: 'Screen and system info',
  description: 'Show the screen size, pixel ratio, language, time zone and other values the system reports.',
  category: 'web',
  keywords: ['device', 'screen', 'resolution', 'user agent', 'viewport', 'pixel ratio', 'time zone', 'orientation'],
  aliases: [{ slug: 'device-information', mode: 'show' }],
  modes: [showModeSpec],
});
