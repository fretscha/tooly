import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const recordModeSpec = defineModeSpec({
  id: 'record',
  title: 'Camera recorder',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page films with the camera of the person in front of it; there is no input to send, so a request would have
  // nothing to compute.
  api: false,
  example: {},
});

export const cameraSpec = defineToolSpec({
  slug: 'camera',
  name: 'Camera recorder',
  description: 'Show the camera, take a photo or record a short clip, play it back and save it.',
  category: 'web',
  keywords: ['camera', 'webcam', 'recorder', 'video', 'photo', 'record', 'clip', 'microphone'],
  aliases: [{ slug: 'camera-recorder', mode: 'record' }],
  modes: [recordModeSpec],
});
