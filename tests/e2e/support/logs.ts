const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The console line Chromium writes for a failed HTTP response, anchored on the exact URL (the shared fixture appends
 * the message location as "(url)"), so that a 404 of any other resource still fails the test.
 */
export function httpErrorLog(status: number | 'any 4xx', url: string): RegExp {
  const code = status === 'any 4xx' ? '4\\d\\d' : String(status);
  return new RegExp(
    `Failed to load resource: the server responded with a status of ${code} \\(.*\\) \\(${escape(url)}\\)$`,
  );
}
