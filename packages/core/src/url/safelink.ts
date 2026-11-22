import { ToolError } from '../errors.ts';
import { parseUrlStrict } from './url.ts';

const SAFELINK_HOST = 'safelinks.protection.outlook.com';

const notASafelink = () => new ToolError('not-a-safelink', 'The input is not an Outlook safelink.', { field: 'url' });

/** Reads the link out of an Outlook safelink; the host is checked so that a look-alike address is never "decoded". */
export function decodeSafelink(text: string): string {
  const wrapper = parseUrlStrict(text);
  // The URL class lower-cases the host, so the comparison ignores case.
  const { hostname } = wrapper;
  if (hostname !== SAFELINK_HOST && !hostname.endsWith(`.${SAFELINK_HOST}`)) throw notASafelink();
  const target = wrapper.searchParams.get('url');
  if (target === null) throw notASafelink();
  try {
    new URL(target);
    return target;
  } catch {
    // No cause: the platform's TypeError carries the wrapped link as `.input`, and a link can hold credentials.
    throw notASafelink();
  }
}
