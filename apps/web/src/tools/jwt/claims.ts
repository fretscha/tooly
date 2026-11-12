const TIME_CLAIMS = ['exp', 'nbf', 'iat'] as const;

/** NumericDate claims as "YYYY-MM-DD HH:MM:SS" in UTC; claims that are not finite numbers are skipped. */
export function timeClaims(payload: Record<string, unknown>): Array<{ claim: string; date: string }> {
  return TIME_CLAIMS.flatMap((claim) => {
    const value = payload[claim];
    if (typeof value !== 'number' || !Number.isFinite(value)) return [];
    const date = new Date(value * 1000);
    if (Number.isNaN(date.getTime())) return [];
    return [{ claim, date: date.toISOString().slice(0, 19).replace('T', ' ') }];
  });
}

/** Parses an editor's JSON text; undefined unless it is a JSON object. */
export function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
