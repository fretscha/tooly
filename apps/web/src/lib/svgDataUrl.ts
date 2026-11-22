// Small enough for String.fromCharCode's argument limit in every engine.
const CHUNK = 0x8000;

/**
 * A data: URL of an SVG document. The Base64 is made from the UTF-8 bytes, because btoa alone refuses any character
 * above U+00FF. The only place such a URL goes is an <img> src, where the browser never runs the SVG's scripts.
 */
export function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}
