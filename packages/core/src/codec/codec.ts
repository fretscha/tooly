import { decode as decodeEntities, escape as escapeEntities } from 'he';
import { base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import { ToolError } from '../errors.ts';

export type CodecId = 'base64' | 'base64url' | 'url' | 'html-entities' | 'binary' | 'unicode-escape';

const encoder = new TextEncoder();
// ignoreBOM keeps a leading U+FEFF in the output; the default would silently strip it and break round trips.
const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function assertWellFormed(text: string): void {
  // TextEncoder would silently replace a lone surrogate with U+FFFD, corrupting the data.
  if (!text.isWellFormed()) {
    throw new ToolError('invalid-unicode', 'The text contains a lone surrogate and cannot be encoded as UTF-8.');
  }
}

function toBytes(text: string): Uint8Array {
  assertWellFormed(text);
  return encoder.encode(text);
}

function fromBytes(bytes: Uint8Array): string {
  try {
    return strictDecoder.decode(bytes);
  } catch (cause) {
    throw new ToolError('invalid-utf8', 'The decoded bytes are not valid UTF-8 text.', { cause });
  }
}

const BASE64_ALPHABET = { base64: /^[A-Za-z0-9+/]*={0,2}$/, base64url: /^[A-Za-z0-9_-]*={0,2}$/ };

function decodeBase64(codec: 'base64' | 'base64url', text: string): string {
  // uint8array-extras is lenient (it accepts both alphabets mixed), so enforce the chosen one first.
  const cleaned = text.replace(/\s+/g, '');
  if (!BASE64_ALPHABET[codec].test(cleaned)) {
    throw new ToolError('invalid-base64', `The input is not valid ${codec}.`);
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToUint8Array(cleaned);
  } catch (cause) {
    throw new ToolError('invalid-base64', `The input is not valid ${codec}.`, { cause });
  }
  return fromBytes(bytes);
}

// encodeURIComponent leaves !'()* unescaped; RFC 3986 reserves them.
function encodeUrl(text: string): string {
  assertWellFormed(text);
  return encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function decodeUrl(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch (cause) {
    throw new ToolError('invalid-url-encoding', 'The input contains a malformed percent-escape.', { cause });
  }
}

function encodeBinary(text: string): string {
  return Array.from(toBytes(text), (b) => b.toString(2).padStart(8, '0')).join(' ');
}

function decodeBinary(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') {
    return '';
  }
  const groups = trimmed.split(/\s+/);
  const bytes = new Uint8Array(groups.length);
  groups.forEach((group, i) => {
    if (!/^[01]{8}$/.test(group)) {
      throw new ToolError('invalid-binary', `"${group}" is not a group of exactly 8 bits.`);
    }
    bytes[i] = Number.parseInt(group, 2);
  });
  return fromBytes(bytes);
}

// Escapes UTF-16 code units, as in JavaScript source, so astral characters become surrogate pairs.
function encodeUnicodeEscape(text: string): string {
  assertWellFormed(text);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += `\\u${text.charCodeAt(i).toString(16).padStart(4, '0')}`;
  }
  return out;
}

function decodeUnicodeEscape(text: string): string {
  const decoded = text.replace(/\\u(.{0,4})/gs, (_match, digits: string) => {
    if (!/^[0-9a-fA-F]{4}$/.test(digits)) {
      throw new ToolError('invalid-unicode-escape', 'A \\u escape must be followed by exactly 4 hex digits.');
    }
    return String.fromCharCode(Number.parseInt(digits, 16));
  });
  if (!decoded.isWellFormed()) {
    throw new ToolError('invalid-unicode-escape', 'The escapes produce an unpaired surrogate.');
  }
  return decoded;
}

export function encodeText(codec: CodecId, text: string): string {
  switch (codec) {
    case 'base64':
      return uint8ArrayToBase64(toBytes(text));
    case 'base64url':
      return uint8ArrayToBase64(toBytes(text), { urlSafe: true });
    case 'url':
      return encodeUrl(text);
    case 'html-entities':
      return escapeEntities(text);
    case 'binary':
      return encodeBinary(text);
    case 'unicode-escape':
      return encodeUnicodeEscape(text);
  }
}

export function decodeText(codec: CodecId, text: string): string {
  switch (codec) {
    case 'base64':
    case 'base64url':
      return decodeBase64(codec, text);
    case 'url':
      return decodeUrl(text);
    case 'html-entities':
      return decodeEntities(text);
    case 'binary':
      return decodeBinary(text);
    case 'unicode-escape':
      return decodeUnicodeEscape(text);
  }
}
