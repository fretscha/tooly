import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Only #rrggbb ever reaches the SVG's attributes, so a colour cannot carry markup.
const colour = (fallback: string) =>
  v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour written as #rrggbb.')), fallback);

const appearance = {
  ecc: v.optional(v.picklist(['L', 'M', 'Q', 'H']), 'M'),
  foreground: colour('#000000'),
  background: colour('#ffffff'),
};

// 2,953 is what version 40 holds at level L, the most any QR code carries; whether a text fits at the chosen level is
// decided by the core, which counts UTF-8 bytes.
export const textModeSpec = defineModeSpec({
  id: 'text',
  title: 'Text',
  input: v.object({ text: v.pipe(v.string(), v.minLength(1), v.maxLength(2_953)), ...appearance }),
  output: v.object({ svg: v.string() }),
  runsOn: 'browser',
  ui: { imageField: 'svg' },
  // The text is private (a link with a token, a note), so it is neither in the URL nor stored.
  urlFields: ['ecc', 'foreground', 'background'],
  persistFields: ['ecc', 'foreground', 'background'],
  example: { text: 'https://example.org/', ecc: 'M', foreground: '#000000', background: '#ffffff' },
});

const PASSWORD_TOO_LONG = 'A Wi-Fi password has at most 63 characters.';

// The payload holds the password, so the mode is secret: no urlFields or persistFields (the contract refuses them on a
// secret mode, so the options are not remembered here either), and the form runs on a button.
export const wifiModeSpec = defineModeSpec({
  id: 'wifi',
  title: 'Wi-Fi',
  input: v.object({
    ssid: v.pipe(v.string(), v.minLength(1), v.maxLength(32)),
    password: v.optional(
      v.pipe(
        v.string(),
        // 63 code points are at most 126 UTF-16 units, so this bounds the string before the code points are counted.
        v.maxLength(126, PASSWORD_TOO_LONG),
        // The same unit as the minimum of 8 in the core: code points, not UTF-16 units.
        v.check((password) => Array.from(password).length <= 63, PASSWORD_TOO_LONG),
      ),
      '',
    ),
    encryption: v.optional(v.picklist(['WPA', 'WEP', 'nopass']), 'WPA'),
    hidden: v.optional(v.boolean(), false),
    ...appearance,
  }),
  output: v.object({ svg: v.string(), payload: v.string() }),
  runsOn: 'browser',
  secret: true,
  ui: { fields: { password: { widget: 'secret' } }, imageField: 'svg' },
  example: {
    ssid: 'Home',
    password: 'correct horse',
    encryption: 'WPA',
    hidden: false,
    ecc: 'M',
    foreground: '#000000',
    background: '#ffffff',
  },
});

export const qrSpec = defineToolSpec({
  slug: 'qr',
  name: 'QR code generator',
  description:
    'Make a QR code as an SVG from a text of up to 2,953 characters, or from the details of a Wi-Fi network (name, password, encryption) so that a phone can join it by scanning. Choose the error correction level (7, 15, 25 or 30 percent of the code may be lost) and the colours, written as #rrggbb. Text that does not fit the chosen level is refused.',
  category: 'web',
  keywords: ['qr', 'qr code', 'barcode', 'wifi', 'wi-fi', 'wlan', 'svg', 'scan', 'matrix code'],
  aliases: [
    { slug: 'qrcode-generator', mode: 'text' },
    { slug: 'wifi-qrcode-generator', mode: 'wifi' },
  ],
  modes: [textModeSpec, wifiModeSpec],
});
