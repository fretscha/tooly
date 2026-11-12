/**
 * Size of a result as the API limit sees it: string code units plus Uint8Array bytes. Keys and numbers are not
 * counted; schemas bound the shape of outputs, so the payloads are what can grow. Iterative so that a deeply
 * nested value cannot overflow the stack, with an early exit so an oversized result is never fully walked.
 */
export function exceedsOutputLimit(value: unknown, limit: number): boolean {
  let total = 0;
  const seen = new Set<object>();
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === 'string') {
      total += current.length;
    } else if (current instanceof Uint8Array) {
      total += current.byteLength;
    } else if (typeof current === 'object' && current !== null && !seen.has(current)) {
      seen.add(current);
      // A loop, not spread: spreading a very large array into push() overflows the argument stack.
      for (const child of Array.isArray(current) ? (current as unknown[]) : Object.values(current)) pending.push(child);
    }
    if (total > limit) return true;
  }
  return false;
}
