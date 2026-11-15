import { ToolError } from '../errors.ts';

/**
 * WebCrypto's `subtle`, or `webcrypto-unavailable`. Browsers expose it only in a secure context, so a page served over
 * plain http:// from a LAN host has `crypto` without `subtle`. Callers check first, outside any try block, so the
 * missing API is never reported as a wrong passphrase or a raw TypeError.
 */
export function requireSubtle(): SubtleCrypto {
  const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (subtle === undefined) {
    throw new ToolError(
      'webcrypto-unavailable',
      'This tool needs WebCrypto, which browsers offer only on a secure page (HTTPS or localhost).',
    );
  }
  return subtle;
}
