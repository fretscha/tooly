/**
 * Saves bytes, text or a Blob as a file through a temporary Blob URL. The type is application/octet-stream unless the
 * caller names one, and the name is a fixed one chosen by the caller (never derived from input), so decoded content is
 * never rendered, opened or sniffed by the page. The file is saved through the download attribute, never navigated to.
 */
export function downloadFile(
  content: Uint8Array | string | Blob,
  filename: string,
  type = 'application/octet-stream',
): void {
  // A Blob (a recorded clip) is wrapped as it is: the browser shares its bytes instead of copying them.
  const part = typeof content === 'string' || content instanceof Blob ? content : new Uint8Array(content);
  const blob = new Blob([part], { type });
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
