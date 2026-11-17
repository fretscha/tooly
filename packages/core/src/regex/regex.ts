import { ToolError } from '../errors.ts';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

export const REGEX_FLAGS = ['i', 'm', 's', 'u', 'v', 'y'] as const;
export type RegexFlag = (typeof REGEX_FLAGS)[number];
export const MAX_REGEX_MATCHES = 1_000;

export interface RegexMatch {
  /** UTF-16 code units, as JavaScript reports them. */
  index: number;
  end: number;
  text: string;
  /** Numbered groups 1..n; null when the group did not take part in the match. */
  groups: (string | null)[];
  named: { name: string; value: string | null }[];
}

export interface RegexTestInput {
  pattern: string;
  flags: RegexFlag[];
  text: string;
}

export interface RegexTestResult {
  count: number;
  truncated: boolean;
  matches: RegexMatch[];
}

// Fixed texts: a message built from the pattern would hand a user's (possibly secret) text to logs and error pages.
const INVALID_REGEX = 'The pattern is not a valid regular expression.';
const TOO_LARGE = 'The matches and their groups are too large to list. Use a smaller text or fewer groups.';
const INVALID_FLAGS = 'The flags cannot be combined.';

function compile({ pattern, flags }: Pick<RegexTestInput, 'pattern' | 'flags'>): RegExp {
  if (new Set(flags).size !== flags.length || (flags.includes('u') && flags.includes('v'))) {
    throw new ToolError('invalid-flags', INVALID_FLAGS, { field: 'flags' });
  }
  try {
    // The g flag is implied: the tester always lists every match.
    return new RegExp(pattern, `g${flags.join('')}`);
  } catch {
    // No cause: the engine's SyntaxError message quotes the pattern.
    throw new ToolError('invalid-regex', INVALID_REGEX, { field: 'pattern' });
  }
}

/** Lists the matches of a JavaScript regular expression, at most MAX_REGEX_MATCHES of them. */
export function testRegex(input: RegexTestInput): RegexTestResult {
  const regex = compile(input);
  const { text } = input;
  // Without the u or v flag a lone surrogate half is a character of its own, so one code unit is the right step.
  const unicode = input.flags.includes('u') || input.flags.includes('v');
  const matches: RegexMatch[] = [];
  let truncated = false;
  let written = 0;
  for (let found = regex.exec(text); found !== null; found = regex.exec(text)) {
    if (matches.length === MAX_REGEX_MATCHES) {
      truncated = true;
      break;
    }
    // Checked before the match is copied into the result, so what accumulates stays bounded. A group can repeat
    // the whole text (`(?=(.*))`), so 1,000 matches may hold far more characters than the text has. Named groups
    // are listed twice (by number and by name), and the name is serialised too.
    written +=
      found[0].length +
      found.reduce((sum, group, at) => sum + (at === 0 ? 0 : ((group as string | undefined)?.length ?? 0)), 0);
    for (const [name, value] of Object.entries((found.groups ?? {}) as Record<string, string | undefined>)) {
      written += name.length + (value?.length ?? 0);
    }
    if (written > MAX_WRITTEN_LENGTH) throw new ToolError('output-too-large', TOO_LARGE);
    // The engine types groups as strings, but one that did not take part is undefined.
    const groups: (string | undefined)[] = found.slice(1);
    const named: Record<string, string | undefined> = found.groups ?? {};
    matches.push({
      index: found.index,
      end: found.index + found[0].length,
      text: found[0],
      groups: groups.map((group) => group ?? null),
      named: Object.entries(named).map(([name, value]) => ({ name, value: value ?? null })),
    });
    if (found[0] === '') {
      // An empty match leaves lastIndex where it was, so without a step the loop would never end.
      const codePoint = unicode ? text.codePointAt(regex.lastIndex) : undefined;
      regex.lastIndex += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
    }
  }
  return { count: matches.length, truncated, matches };
}
