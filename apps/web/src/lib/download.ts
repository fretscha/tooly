/**
 * Saves bytes or text as a file through a temporary Blob URL. The type is always application/octet-stream and the
 * name is a fixed one chosen by the caller (never derived from input), so decoded content is never rendered,
 * opened or sniffed by the page.
 */
export function downloadFile(content: Uint8Array | string, filename: string): void {
  const part = typeof content === 'string' ? content : new Uint8Array(content);
  const blob = new Blob([part], { type: 'application/octet-stream' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.hidden = true;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Revoked a little later: some browsers start reading the Blob only after the click handler returns.
    setTimeout(() => {
      URL.revokeObjectURL(href);
    }, 1000);
  }
}
