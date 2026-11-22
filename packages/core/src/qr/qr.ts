import { renderSVG } from 'uqr';
import { ToolError } from '../errors.ts';

export interface QrOptions {
  ecc: 'L' | 'M' | 'Q' | 'H';
  foreground: string;
  background: string;
}

export interface WifiInput {
  ssid: string;
  password: string;
  encryption: 'WPA' | 'WEP' | 'nopass';
  hidden: boolean;
}

// The library writes both colours into attributes, so anything but #rrggbb is refused here: the schema checks it too,
// but the core is published as a package and can be called without it.
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const MAX_SSID_BYTES = 32;
// A WPA or WPA2 passphrase is 8 to 63 characters (IEEE 802.11i); phones refuse a shorter one when they scan the code.
const MIN_WPA_PASSWORD = 8;
// A quiet zone of four modules is what the QR specification asks for; scanners fail without it.
const BORDER = 4;
const LIBRARY_TOO_LONG = 'Data too long';

function checkColour(field: 'foreground' | 'background', value: string): void {
  if (typeof value !== 'string' || !COLOUR.test(value)) {
    throw new ToolError('invalid-color', 'A colour must be written as #rrggbb.', { field });
  }
}

/**
 * A QR code as a complete SVG document. `field` is the input field the `too-long` error names, for a caller whose
 * text is built from another field (the Wi-Fi payload from the SSID).
 */
export function qrSvg(text: string, options: QrOptions, field = 'text'): string {
  checkColour('foreground', options.foreground);
  checkColour('background', options.background);
  try {
    return renderSVG(text, {
      ecc: options.ecc,
      border: BORDER,
      blackColor: options.foreground,
      whiteColor: options.background,
    });
  } catch (error) {
    // Only the capacity failure is a user error; anything else is a bug and must stay visible. The library's own
    // message and the error are dropped: a surface could end up sending them, and they may carry the data.
    if (error instanceof RangeError && error.message === LIBRARY_TOO_LONG) {
      throw new ToolError('too-long', 'The data does not fit a QR code at this error correction level.', { field });
    }
    throw error;
  }
}

// The characters that end or split a field of the WIFI: string.
const SPECIAL = /[\\;,:"]/g;
const HEX_ONLY = /^[0-9a-fA-F]+$/;
const ENCRYPTIONS: readonly string[] = ['WPA', 'WEP', 'nopass'];

// Phones (the de-facto format of ZXing, Android and iOS) read a value of hex digits only as hex-encoded bytes, so a
// name or password that merely looks like hex would join another network or use another key. Raw quotes mark
// it as text.
function writeField(value: string): string {
  return HEX_ONLY.test(value) ? `"${value}"` : value.replace(SPECIAL, '\\$&');
}

/** The `WIFI:` string a phone camera reads to join a network. An open network carries no password. */
export function wifiPayload(input: WifiInput): string {
  if (new TextEncoder().encode(input.ssid).length > MAX_SSID_BYTES) {
    throw new ToolError('ssid-too-long', 'A network name is at most 32 bytes in UTF-8.', { field: 'ssid' });
  }
  if (!ENCRYPTIONS.includes(input.encryption)) {
    throw new ToolError('invalid-encryption', 'The encryption must be WPA, WEP or nopass.', { field: 'encryption' });
  }
  const open = input.encryption === 'nopass';
  if (!open && input.password === '') {
    throw new ToolError('missing-password', 'A WPA or WEP network needs a password.', { field: 'password' });
  }
  if (input.encryption === 'WPA' && Array.from(input.password).length < MIN_WPA_PASSWORD) {
    throw new ToolError('password-too-short', 'A WPA or WPA2 password has at least 8 characters.', {
      field: 'password',
    });
  }
  return (
    `WIFI:T:${input.encryption};S:${writeField(input.ssid)};` +
    (open ? '' : `P:${writeField(input.password)};`) +
    (input.hidden ? 'H:true;' : '') +
    ';'
  );
}
