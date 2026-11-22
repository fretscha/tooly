import { encodeBase64 } from '../base64.ts';
import { ToolError } from '../errors.ts';
import { escapeMarkup } from './escape.ts';

export interface SvgPlaceholderInput {
  width: number;
  height: number;
  text: string;
  fontSize: number;
  background: string;
  color: string;
}

const MAX_SIDE = 10_000;
const MAX_FONT_SIZE = 1_000;
// Only #rrggbb is ever written into an attribute: a colour is the one value that is not escaped, so it is checked.
const COLOUR = /^#[0-9a-fA-F]{6}$/;

function checkSize(field: 'width' | 'height' | 'fontSize', value: number, max: number): void {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ToolError('invalid-size', `The ${field} must be a whole number from 1 to ${String(max)}.`, { field });
  }
}

function checkColour(field: 'background' | 'color', value: string): void {
  if (typeof value !== 'string' || !COLOUR.test(value)) {
    throw new ToolError('invalid-color', 'A colour must be written as #rrggbb.', { field });
  }
}

/**
 * A rectangle with one centred line of text, as a complete SVG document and as a data URI of it. The core is
 * published as a package, so a caller that skipped the schema is checked here as well.
 */
export function svgPlaceholder(input: SvgPlaceholderInput): { svg: string; dataUri: string } {
  const { width, height, fontSize, background, color } = input;
  checkSize('width', width, MAX_SIDE);
  checkSize('height', height, MAX_SIDE);
  checkSize('fontSize', fontSize, MAX_FONT_SIZE);
  checkColour('background', background);
  checkColour('color', color);
  const [w, h, size] = [String(width), String(height), String(fontSize)];
  const label = input.text === '' ? `${w}x${h}` : input.text;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="${background}"/>` +
    `<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" ` +
    `font-size="${size}" fill="${color}">${escapeMarkup(label)}</text></svg>`;
  const dataUri = `data:image/svg+xml;base64,${encodeBase64(new TextEncoder().encode(svg))}`;
  return { svg, dataUri };
}
