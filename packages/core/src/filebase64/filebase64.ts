import { decodeBase64, encodeBase64 } from '../base64.ts';
import { ToolError } from '../errors.ts';

const DEFAULT_MIME = 'application/octet-stream';
const MAX_MIME_LENGTH = 255;

const NAME = '[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}';
const TOKEN = '[A-Za-z0-9!#$&*+.^_|~-]+';
// RFC 6838 restricted-names for type/subtype, then optional ";key=value" parameters. Spaces, quotes, commas,
// '%' and control characters are deliberately outside the grammar.
const MIME_PATTERN = new RegExp(`^${NAME}/${NAME}(?:;${TOKEN}=${TOKEN})*$`);

function assertMime(mime: string): void {
  // The length check comes first so the regex never runs on attacker-sized input.
  if (mime.length > MAX_MIME_LENGTH || !MIME_PATTERN.test(mime)) {
    throw new ToolError(
      'invalid-mime',
      'The media type must look like "type/subtype" with optional ";key=value" parameters.',
      {
        field: 'mime',
      },
    );
  }
}

export function encodeFile(input: { data: Uint8Array; mime?: string; dataUri: boolean }): string {
  if (input.mime !== undefined) {
    assertMime(input.mime);
  }
  const base64 = encodeBase64(input.data);
  return input.dataUri ? `data:${input.mime ?? DEFAULT_MIME};base64,${base64}` : base64;
}

/**
 * Returns the media type without the ";base64" marker. WHY the strict grammar: the HTTP API sends this value as a
 * Content-Type header for attacker-supplied bytes, so it must never contain CR, LF or anything outside the grammar
 * (header injection).
 */
function parseDataUri(text: string): { data: Uint8Array; mime: string } {
  const comma = text.indexOf(',');
  if (comma === -1) {
    throw new ToolError('unsupported-data-uri', 'The data URI has no payload; expected "data:<type>;base64,<data>".');
  }
  const parts = text.slice('data:'.length, comma).split(';');
  if (parts.pop()?.toLowerCase() !== 'base64') {
    throw new ToolError(
      'unsupported-data-uri',
      'Only base64 data URIs are supported; ";base64" must be the last parameter.',
    );
  }
  const [type = '', ...params] = parts;
  let mime: string;
  if (type === '' && params.length === 0) {
    mime = 'text/plain;charset=US-ASCII';
  } else {
    // Lower-casing only the type/subtype keeps parameter values such as charset exactly as written.
    mime = [type === '' ? 'text/plain' : type.toLowerCase(), ...params].join(';');
  }
  assertMime(mime);
  return { data: decodeBase64(text.slice(comma + 1), 'either'), mime };
}

export function decodeFile(text: string): { data: Uint8Array; mime: string } {
  const trimmed = text.trimStart();
  if (/^data:/i.test(trimmed)) {
    return parseDataUri(trimmed);
  }
  return { data: decodeBase64(text, 'either'), mime: DEFAULT_MIME };
}
