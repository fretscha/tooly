import { loadBrowserMode } from './lib/browserModes.ts';
import { setInlineModeLoader } from './lib/runMode.ts';

// jsdom has no Worker, so runMode runs browser modes inline in tests; the app itself never loads them there.
setInlineModeLoader(loadBrowserMode);
