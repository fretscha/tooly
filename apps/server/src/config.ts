import { isIP } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  port: number;
  basePath: string;
  apiEnabled: boolean;
  apiAuth: 'token' | 'none';
  apiTokenHashes: string[];
  serverTools: boolean;
  toolsDisabled: string[];
  customLinks: Array<{ label: string; url: string }>;
  defaultLocale: 'en' | 'de';
  maxBodyBytes: number;
  maxOutputBytes: number;
  callTimeoutMs: number;
  rateLimitPerMinute: number;
  maxHeavyPerClient: number;
  workerThreads: number;
  allowedHosts: string[];
  trustProxy: number;
  dnsServers: string[] | 'system';
  webRoot: string;
  logLevel: string;
}

export class ConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const SHA256_HEX = /^[0-9a-f]{64}$/;
const BASE_PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/;
const DECIMAL = /^[0-9]+$/;
const MAX_CUSTOM_LINKS = 20;
const MAX_LABEL_LENGTH = 40;
const MAX_URL_LENGTH = 2048;

// Resolved from this file so the default does not depend on the process working directory.
const SERVER_PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

type Env = Record<string, string | undefined>;

const HOSTNAME_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** host[:port] as a Host header carries it: a DNS name, an IPv4 address or a bracketed IPv6 address. */
function isAllowedHost(entry: string): boolean {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
  if (bracketed) return isIP(bracketed[1] ?? '') === 6 && validPort(bracketed[2]);
  const [host = '', port, ...rest] = entry.split(':');
  if (rest.length > 0 || !validPort(port) || host.length === 0 || host.length > 253) return false;
  return isIP(host) === 4 || host.split('.').every((label) => HOSTNAME_LABEL.test(label));
}

function parseDnsServer(entry: string): boolean {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
  if (bracketed) {
    return isIP(bracketed[1] ?? '') === 6 && validPort(bracketed[2]);
  }
  const colons = entry.split(':').length - 1;
  if (colons === 1) {
    const [host = '', port] = entry.split(':');
    return isIP(host) === 4 && validPort(port);
  }
  return isIP(entry) !== 0;
}

function validPort(port: string | undefined): boolean {
  if (port === undefined) return true;
  const n = Number(port);
  return DECIMAL.test(port) && n >= 1 && n <= 65535;
}

function normaliseBasePath(raw: string): string | undefined {
  const trimmed = raw.replace(/\/+$/, '').replace(/^\//, '');
  if (trimmed === '') return '';
  const segments = trimmed.split('/');
  // Empty segments (from "//"), "." and ".." would let a path escape or alias the mount point.
  if (!segments.every((s) => BASE_PATH_SEGMENT.test(s) && !/^\.+$/.test(s))) return undefined;
  return `/${segments.join('/')}`;
}

/** Collects every problem so an operator fixes the whole environment in one pass. */
export function loadConfig(env: Env, knownTools: string[]): Config {
  const problems: string[] = [];
  const get = (name: string): string | undefined => {
    const value = env[name];
    return value === undefined || value === '' ? undefined : value;
  };

  const bool = (name: string, fallback: boolean): boolean => {
    const raw = get(name);
    if (raw === undefined) return fallback;
    const v = raw.toLowerCase();
    if (v === 'true' || v === '1') return true;
    if (v === 'false' || v === '0') return false;
    problems.push(`${name}: must be one of true, false, 1, 0`);
    return fallback;
  };

  const int = (name: string, fallback: number, min: number, max: number): number => {
    const raw = get(name);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!DECIMAL.test(raw) || !Number.isSafeInteger(n) || n < min || n > max) {
      problems.push(`${name}: must be a base-10 integer between ${String(min)} and ${String(max)}`);
      return fallback;
    }
    return n;
  };

  const oneOf = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
    const raw = get(name);
    if (raw === undefined) return fallback;
    const match = allowed.find((a) => a === raw);
    if (match === undefined) {
      problems.push(`${name}: must be one of ${allowed.join(', ')}`);
      return fallback;
    }
    return match;
  };

  const list = (name: string): string[] | undefined =>
    get(name)
      ?.split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '');

  const port = int('PORT', 8080, 1, 65535);
  const apiEnabled = bool('API_ENABLED', false);
  const apiAuth = oneOf('API_AUTH', ['token', 'none'] as const, 'token');
  const serverTools = bool('SERVER_TOOLS', false);
  const maxBodyBytes = int('MAX_BODY_BYTES', 1_048_576, 1, 104_857_600);
  const maxOutputBytes = int('MAX_OUTPUT_BYTES', 8_388_608, 1024, 104_857_600);
  const callTimeoutMs = int('CALL_TIMEOUT_MS', 5000, 100, 60_000);
  const rateLimitPerMinute = int('RATE_LIMIT_PER_MIN', 60, 1, 100_000);
  const trustProxy = int('TRUST_PROXY', 0, 0, 10);
  const workerThreads = int('WORKER_THREADS', 4, 1, 64);
  // The default can never fill the pool: with few threads it shrinks so an explicit setting is not needed to boot.
  const maxHeavyPerClient = int('MAX_HEAVY_PER_CLIENT', Math.min(2, Math.max(1, workerThreads - 1)), 1, 64);
  if (maxHeavyPerClient >= workerThreads && !(workerThreads === 1 && maxHeavyPerClient === 1)) {
    problems.push(
      'MAX_HEAVY_PER_CLIENT: must be lower than WORKER_THREADS (or 1 when WORKER_THREADS is 1); otherwise one caller could occupy the whole pool and starve everyone else',
    );
  }
  const defaultLocale = oneOf('DEFAULT_LOCALE', ['en', 'de'] as const, 'en');
  const logLevel = oneOf('LOG_LEVEL', LOG_LEVELS, 'info');

  let basePath = '';
  const rawBase = get('BASE_PATH');
  if (rawBase !== undefined) {
    const normalised = normaliseBasePath(rawBase);
    if (normalised === undefined) {
      problems.push('BASE_PATH: segments may only contain A-Z a-z 0-9 . _ ~ - (no "..", "//", spaces, "?" or "#")');
    } else {
      basePath = normalised;
    }
  }

  // Values are never echoed: a malformed entry may be a plaintext token.
  const apiTokenHashes: string[] = [];
  const tokenEntries = list('API_TOKENS') ?? [];
  let tokensValid = true;
  for (const [i, entry] of tokenEntries.entries()) {
    const lower = entry.toLowerCase();
    if (SHA256_HEX.test(lower)) {
      apiTokenHashes.push(lower);
    } else {
      tokensValid = false;
      problems.push(`API_TOKENS: entry ${String(i + 1)} must be a SHA-256 hex digest (64 hex characters)`);
    }
  }
  if (apiEnabled && apiAuth === 'token' && tokensValid && apiTokenHashes.length === 0) {
    problems.push('API_TOKENS: at least one token hash is required when API_ENABLED is true and API_AUTH is token');
  }

  const checkTools = (name: string, slugs: string[]): void => {
    for (const slug of slugs) {
      if (!knownTools.includes(slug)) problems.push(`${name}: unknown tool "${slug}"`);
    }
  };
  const disabled = list('TOOLS_DISABLED');
  const enabled = list('TOOLS_ENABLED');
  // An explicitly set but empty list would silently disable every tool (or none): treat it as a typo.
  for (const [name, slugs] of [
    ['TOOLS_DISABLED', disabled],
    ['TOOLS_ENABLED', enabled],
  ] as const) {
    if (!slugs) continue;
    if (slugs.length === 0) problems.push(`${name}: must list at least one tool slug when set`);
    checkTools(name, slugs);
  }
  if (disabled && enabled) problems.push('TOOLS_ENABLED: cannot be combined with TOOLS_DISABLED');
  const toolsDisabled = enabled ? knownTools.filter((t) => !enabled.includes(t)) : (disabled ?? []);

  const customLinks = parseCustomLinks(get('CUSTOM_LINKS'), problems);

  let dnsServers: string[] | 'system' = ['1.1.1.1', '9.9.9.9'];
  const rawDns = get('DNS_SERVERS');
  if (rawDns !== undefined) {
    if (rawDns.trim().toLowerCase() === 'system') {
      dnsServers = 'system';
    } else {
      const entries = list('DNS_SERVERS') ?? [];
      const bad = entries.filter((e) => !parseDnsServer(e));
      if (bad.length > 0 || entries.length === 0) {
        problems.push(
          `DNS_SERVERS: must be "system" or comma-separated IP addresses with optional port (${bad.join(', ')})`,
        );
      } else {
        dnsServers = entries;
      }
    }
  }

  const allowedHosts: string[] = [];
  for (const [i, entry] of (list('ALLOWED_HOSTS') ?? []).entries()) {
    const host = entry.toLowerCase();
    if (isAllowedHost(host)) allowedHosts.push(host);
    else problems.push(`ALLOWED_HOSTS: entry ${String(i + 1)} must be a hostname or IP address with an optional port`);
  }
  if (
    get('ALLOWED_HOSTS') !== undefined &&
    allowedHosts.length === 0 &&
    !problems.some((p) => p.startsWith('ALLOWED_HOSTS'))
  ) {
    problems.push('ALLOWED_HOSTS: must list at least one host when set');
  }

  // NOTE(bundling): this default is derived from this file's location (../web/dist); the bundling task must revisit it.
  const webRoot = get('WEB_ROOT') ?? resolve(SERVER_PACKAGE_DIR, '../web/dist');

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    port,
    basePath,
    apiEnabled,
    apiAuth,
    apiTokenHashes,
    serverTools,
    toolsDisabled,
    customLinks,
    defaultLocale,
    maxBodyBytes,
    maxOutputBytes,
    callTimeoutMs,
    rateLimitPerMinute,
    maxHeavyPerClient,
    workerThreads,
    allowedHosts,
    trustProxy,
    dnsServers,
    webRoot,
    logLevel,
  };
}

function parseCustomLinks(raw: string | undefined, problems: string[]): Array<{ label: string; url: string }> {
  if (raw === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    problems.push('CUSTOM_LINKS: must be valid JSON');
    return [];
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_CUSTOM_LINKS) {
    problems.push(`CUSTOM_LINKS: must be an array of at most ${String(MAX_CUSTOM_LINKS)} entries`);
    return [];
  }
  const links: Array<{ label: string; url: string }> = [];
  const before = problems.length;
  parsed.forEach((item: unknown, i) => {
    const entry = item as { label?: unknown; url?: unknown } | null;
    const label = entry?.label;
    const url = entry?.url;
    if (typeof label !== 'string' || label.length < 1 || label.length > MAX_LABEL_LENGTH) {
      problems.push(
        `CUSTOM_LINKS: entry ${String(i + 1)} label must be a string of 1..${String(MAX_LABEL_LENGTH)} characters`,
      );
      return;
    }
    if (typeof url !== 'string' || !isHttpUrl(url)) {
      problems.push(
        `CUSTOM_LINKS: entry ${String(i + 1)} url must be an absolute http: or https: URL of at most ${String(MAX_URL_LENGTH)} characters without credentials`,
      );
      return;
    }
    links.push({ label, url });
  });
  return problems.length > before ? [] : links;
}

function isHttpUrl(value: string): boolean {
  try {
    if (value.length > MAX_URL_LENGTH) return false;
    const { protocol, username, password } = new URL(value);
    // Userinfo in a link rendered to every visitor would leak credentials.
    return (protocol === 'http:' || protocol === 'https:') && username === '' && password === '';
  } catch {
    return false;
  }
}

/** Safe to log: token hashes are credentials-equivalent for offline guessing, so only their count is kept. */
export function redactConfig(config: Config): Record<string, unknown> {
  const { apiTokenHashes, ...rest } = config;
  return { ...rest, apiTokenCount: apiTokenHashes.length };
}

/** Deployment mistakes that are legal configuration but weaken the access controls; logged once at startup. */
export function startupWarnings(config: Config): string[] {
  const warnings: string[] = [];
  if (config.apiEnabled && config.trustProxy === 0) {
    warnings.push(
      'TRUST_PROXY is 0: if this server runs behind a reverse proxy, all clients share one rate-limit key. Set TRUST_PROXY to the number of proxies in front.',
    );
  }
  if (config.serverTools && config.allowedHosts.length === 0) {
    warnings.push(
      "SERVER_TOOLS is on but ALLOWED_HOSTS is empty: on an intranet deployment a DNS rebinding page could reach the server tools through a visitor's browser. Set ALLOWED_HOSTS to the host names this server is served under.",
    );
  }
  return warnings;
}
