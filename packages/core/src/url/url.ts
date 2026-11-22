import { ToolError } from '../errors.ts';

export interface ParsedUrl {
  protocol: string;
  username: string;
  password: string;
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
  origin: string;
  params: Array<{ key: string; value: string }>;
}

/** Parses an absolute URL as a browser would; a relative reference has no meaning without a base and is refused. */
export function parseUrlStrict(text: string): URL {
  try {
    return new URL(text.trim());
  } catch {
    // No cause: the platform's TypeError carries the whole input as `.input`, and a URL can hold credentials.
    throw new ToolError('invalid-url', 'The input is not an absolute URL.', { field: 'url' });
  }
}

export function parseUrl(text: string): ParsedUrl {
  const url = parseUrlStrict(text);
  return {
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    origin: url.origin,
    params: Array.from(url.searchParams, ([key, value]) => ({ key, value })),
  };
}
