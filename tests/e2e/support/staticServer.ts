import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { HOST, PORTS, staticDist } from './env.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const root = resolve(process.argv[2] ?? staticDist());

/** Maps a URL path to a file the way GitHub Pages or Netlify do: "/" is index.html, "/x" is x.html. No redirects. */
function candidates(pathname: string): string[] {
  if (pathname.endsWith('/')) return [`${pathname}index.html`];
  return extname(pathname) === '' ? [`${pathname}.html`, `${pathname}/index.html`] : [pathname];
}

async function read(pathname: string): Promise<{ body: Buffer; type: string } | undefined> {
  for (const candidate of candidates(pathname)) {
    const file = normalize(join(root, candidate));
    // The path was decoded, so ".." could still arrive; never leave the served directory.
    if (!file.startsWith(root + sep)) continue;
    try {
      return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' };
    } catch {
      // Try the next candidate.
    }
  }
  return undefined;
}

const server = createServer((request, response) => {
  void (async () => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://static.invalid').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    const hit = request.method === 'GET' || request.method === 'HEAD' ? await read(pathname) : undefined;
    if (hit) {
      response.writeHead(200, { 'Content-Type': hit.type }).end(request.method === 'HEAD' ? undefined : hit.body);
      return;
    }
    const page = await read('/404.html');
    response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end(page?.body ?? 'Not found');
  })().catch((error: unknown) => {
    console.error(`[static] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
    response.writeHead(500).end();
  });
});

server.listen(PORTS.static, HOST, () => {
  console.log(`[static] ${new Date().toISOString()} serving ${root} on ${HOST}:${String(PORTS.static)}`);
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
