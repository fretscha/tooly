/**
 * Client-side warnings for failures the UI recovers from (blocked storage, missing config). They go to the
 * console only: the shell sends nothing anywhere. Never pass user input or stored values here.
 */
export function logWarning(where: string, message: string, error?: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : '';
  console.warn(`[tooly] ${new Date().toISOString()} ${where}: ${message}${detail ? ` (${detail})` : ''}`);
}
