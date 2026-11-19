import { normalizeEmail } from 'email-normalizer';

// 64 characters of local part, "@" and 255 of domain: no address is longer, and the cap keeps one long line from
// being fed to the library's pattern matching.
const MAX_LINE_LENGTH = 320;

function normalizeLine(line: string): string | null {
  if (line.length > MAX_LINE_LENGTH) return null;
  try {
    const normalized = normalizeEmail({ email: line });
    // Dots and the plus tag are removed for some providers, so `+a@gmail.com` would come out as `@gmail.com`.
    return normalized.startsWith('@') ? null : normalized;
  } catch {
    // The library's only failure is "Invalid email"; its text is not passed on, the line is simply marked invalid.
    return null;
  }
}

/** One address per line. A line that is not an address becomes an empty line, so the output stays line for line. */
export function normalizeEmails(text: string): { text: string; total: number; invalid: number } {
  const lines = text.split(/\r\n|\n|\r/);
  // A final line break starts no line (and an empty text has no line at all).
  if (lines[lines.length - 1] === '') lines.pop();
  let total = 0;
  let invalid = 0;
  const out = lines.map((raw) => {
    const line = raw.trim();
    if (line === '') return '';
    total += 1;
    const normalized = normalizeLine(line);
    if (normalized === null) {
      invalid += 1;
      return '';
    }
    return normalized;
  });
  return { text: out.join('\n'), total, invalid };
}
