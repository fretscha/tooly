import { m } from '../../paraglide/messages.js';
import type { Locale } from '../../lib/locale.ts';

export const CODECS = ['base64', 'base64url', 'url', 'html-entities', 'binary', 'unicode-escape', 'nato'] as const;
export type Codec = (typeof CODECS)[number];

export function isCodec(value: unknown): value is Codec {
  return typeof value === 'string' && (CODECS as readonly string[]).includes(value);
}

export function codecLabel(codec: Codec, locale: Locale): string {
  const options = { locale };
  switch (codec) {
    case 'base64':
      return m.codec_option_base64({}, options);
    case 'base64url':
      return m.codec_option_base64url({}, options);
    case 'url':
      return m.codec_option_url({}, options);
    case 'html-entities':
      return m.codec_option_html_entities({}, options);
    case 'binary':
      return m.codec_option_binary({}, options);
    case 'unicode-escape':
      return m.codec_option_unicode_escape({}, options);
    case 'nato':
      return m.codec_option_nato({}, options);
  }
}
