// Packages that typecheck core sources (tools, web) do not include core's ambient declarations, so pull it in here.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./tr46.d.ts" />
import { toASCII } from 'tr46';
import { ToolError } from '../errors.ts';
import type { DnsRecordType, DnsResolver } from './types.ts';

export type DnsLookupError = 'not-found' | 'timeout' | 'failed';

export interface DnsLookupResult {
  name: string;
  results: Array<{ type: DnsRecordType; records: string[]; error?: DnsLookupError }>;
}

const MAX_NAME_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
// Bounds response size: a TXT or NS set can be arbitrarily large and is relayed to the caller.
const MAX_RECORD_LENGTH = 4096;
const MAX_RECORDS_PER_TYPE = 100;

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^\[?[0-9a-f]*:[0-9a-f:.]*:[0-9a-f:.]*\]?$/i;
// Control characters and whitespace; checked on the raw input so nothing is hidden by normalisation.
// eslint-disable-next-line no-control-regex
const CONTROL_OR_SPACE = /[\u0000- \u007f-\u009f]/;
// Leading underscore is allowed for service labels such as _dmarc and _sip._tcp.
const LABEL = /^_?[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

function invalid(message: string): ToolError {
  return new ToolError('invalid-hostname', message, { field: 'name' });
}

function assertNotIpLiteral(candidate: string): void {
  const withoutDot = candidate.endsWith('.') ? candidate.slice(0, -1) : candidate;
  if (IPV4.test(withoutDot) || IPV6.test(candidate)) {
    throw invalid('An IP address is not a hostname. For a reverse (PTR) lookup, enter its reverse name instead.');
  }
}

/** Trims, lower-cases, strips one trailing dot and converts to punycode; throws `invalid-hostname`. */
export function normalizeDnsName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') {
    throw invalid('Enter a hostname to look up.');
  }
  if (CONTROL_OR_SPACE.test(trimmed)) {
    throw invalid('The hostname must not contain spaces or control characters.');
  }
  assertNotIpLiteral(trimmed);
  if (/[:/@?#\\]/.test(trimmed)) {
    throw invalid('Enter a bare hostname without a scheme, path, port or user name.');
  }

  // Strip the dot after conversion: UTS #46 maps U+3002 and friends to '.', so they must behave like one.
  const converted = toASCII(trimmed.toLowerCase(), { checkBidi: true, checkJoiners: true });
  if (converted === null) {
    throw invalid('The hostname is not a valid internationalised domain name.');
  }
  const ascii = converted.endsWith('.') ? converted.slice(0, -1) : converted;
  if (ascii === '') {
    throw invalid('Enter a hostname to look up.');
  }
  // Conversion can turn fullwidth digits and ideographic dots into a plain IPv4 literal.
  assertNotIpLiteral(ascii);
  if (ascii.length > MAX_NAME_LENGTH) {
    throw invalid(`The hostname is longer than ${String(MAX_NAME_LENGTH)} characters.`);
  }
  for (const label of ascii.split('.')) {
    if (label === '') {
      throw invalid('The hostname contains an empty label.');
    }
    if (label.length > MAX_LABEL_LENGTH) {
      throw invalid(`A label is longer than ${String(MAX_LABEL_LENGTH)} characters.`);
    }
    if (!LABEL.test(label)) {
      throw invalid('Labels may only use a-z, 0-9 and hyphens, and must not start or end with a hyphen.');
    }
  }
  return ascii;
}

function errorKind(error: unknown): DnsLookupError {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  if (code === 'ENOTFOUND' || code === 'ENODATA') {
    return 'not-found';
  }
  if (code === 'ETIMEOUT' || code === 'ETIMEDOUT') {
    return 'timeout';
  }
  return 'failed';
}

/** One failing type never fails the call; raw resolver messages are dropped because they can name resolver addresses. */
export async function lookupDns(
  input: { name: string; types: DnsRecordType[] },
  resolver: DnsResolver,
): Promise<DnsLookupResult> {
  const name = normalizeDnsName(input.name);
  const types = [...new Set(input.types)];
  const results = await Promise.all(
    types.map(async (type): Promise<DnsLookupResult['results'][number]> => {
      try {
        const records = await resolver.resolve(name, type);
        return {
          type,
          records: records.slice(0, MAX_RECORDS_PER_TYPE).map((r) => r.slice(0, MAX_RECORD_LENGTH)),
        };
      } catch (error) {
        return { type, records: [], error: errorKind(error) };
      }
    }),
  );
  return { name, results };
}
