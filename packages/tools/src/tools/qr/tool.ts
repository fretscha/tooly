import { qrSvg, wifiPayload } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { qrSpec as spec, textModeSpec, wifiModeSpec } from './schema.ts';

const text = withRun(textModeSpec, ({ text: value, ...options }) => ({ svg: qrSvg(value, options) }));

const wifi = withRun(wifiModeSpec, ({ ssid, password, encryption, hidden, ...options }) => {
  const payload = wifiPayload({ ssid, password, encryption, hidden });
  return { svg: qrSvg(payload, options, 'ssid'), payload };
});

export const qrTool = implementTool(spec, [text, wifi]);
