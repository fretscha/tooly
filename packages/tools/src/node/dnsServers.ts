import { isIP } from 'node:net';

const DECIMAL = /^[0-9]+$/;

function validPort(port: string | undefined): boolean {
  if (port === undefined) return true;
  const n = Number(port);
  return DECIMAL.test(port) && n >= 1 && n <= 65_535;
}

function validServer(entry: string): boolean {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
  if (bracketed) return isIP(bracketed[1] ?? '') === 6 && validPort(bracketed[2]);
  const colons = entry.split(':').length - 1;
  if (colons === 1) {
    const [host = '', port] = entry.split(':');
    return isIP(host) === 4 && validPort(port);
  }
  return isIP(entry) !== 0;
}

/** The `DNS_SERVERS` syntax shared by the server and the CLI; throws a plain Error naming the bad entries. */
export function parseDnsServers(raw: string | undefined): string[] | 'system' {
  if (raw === undefined) return ['1.1.1.1', '9.9.9.9'];
  if (raw.trim().toLowerCase() === 'system') return 'system';
  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  const bad = entries.filter((e) => !validServer(e));
  if (bad.length > 0 || entries.length === 0) {
    throw new Error(
      `DNS_SERVERS: must be "system" or comma-separated IP addresses with optional port (${bad.join(', ')})`,
    );
  }
  return entries;
}
