import Bowser from 'bowser';
import { ToolError } from '../errors.ts';

const INVALID = 'The user agent is empty or cannot be read.';

export interface UserAgentInfo {
  browserName: string;
  browserVersion: string;
  engineName: string;
  engineVersion: string;
  osName: string;
  osVersion: string;
  osVersionName: string;
  platformType: string;
  platformVendor: string;
  platformModel: string;
}

export function parseUserAgent(text: string): UserAgentInfo {
  const invalid = () => new ToolError('invalid-user-agent', INVALID, { field: 'userAgent' });
  const userAgent = typeof text === 'string' ? text.trim() : '';
  if (userAgent === '') throw invalid();
  let parsed: ReturnType<typeof Bowser.parse>;
  try {
    parsed = Bowser.parse(userAgent);
  } catch {
    // The string guard above makes this nearly unreachable today; it stays so a future library version that throws on
    // some input still ends as the fixed error. No cause is kept: the library's exceptions are its own wording and a surface could end up sending one.
    throw invalid();
  }
  return {
    browserName: parsed.browser.name ?? '',
    browserVersion: parsed.browser.version ?? '',
    engineName: parsed.engine.name ?? '',
    engineVersion: parsed.engine.version ?? '',
    osName: parsed.os.name ?? '',
    osVersion: parsed.os.version ?? '',
    osVersionName: parsed.os.versionName ?? '',
    platformType: parsed.platform.type ?? '',
    platformVendor: parsed.platform.vendor ?? '',
    platformModel: parsed.platform.model ?? '',
  };
}
