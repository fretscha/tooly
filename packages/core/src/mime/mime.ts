import { ToolError } from '../errors.ts';

interface MimeRecord {
  extensions?: string[];
  compressible?: boolean;
  charset?: string;
}

interface MimeIndex {
  /** Only the types that have an extension, sorted by type. */
  types: ReadonlyMap<string, MimeRecord>;
  byExtension: ReadonlyMap<string, string[]>;
}

const MAX_LISTED = 200;
let index: Promise<MimeIndex> | undefined;

/**
 * mime-db is about 200 kB of JSON, so it is a chunk of its own, fetched when a lookup first runs. The extension index
 * is built once from it. Maps, not plain objects, so that a name like `constructor` is never found by accident. A
 * failed load is forgotten, so that one lost chunk fetch does not break every lookup until the page is reloaded.
 */
function loadIndex(): Promise<MimeIndex> {
  if (index !== undefined) return index;
  const loading = import('mime-db/db.json', { with: { type: 'json' } }).then(({ default: db }) => {
    const records = db as Readonly<Record<string, MimeRecord>>;
    const types = new Map<string, MimeRecord>();
    const byExtension = new Map<string, string[]>();
    for (const type of Object.keys(records).sort()) {
      const record = records[type];
      if (record?.extensions === undefined || record.extensions.length === 0) continue;
      types.set(type, record);
      for (const extension of record.extensions) {
        const known = byExtension.get(extension);
        if (known === undefined) byExtension.set(extension, [type]);
        else known.push(type);
      }
    }
    return { types, byExtension };
  });
  index = loading;
  loading.catch(() => {
    if (index === loading) index = undefined;
  });
  return loading;
}

export async function mimeByExtension(extension: string): Promise<string[]> {
  const { byExtension } = await loadIndex();
  const found = byExtension.get(extension.trim().replace(/^\./, '').toLowerCase());
  if (found === undefined) {
    throw new ToolError('unknown-extension', 'No MIME type is registered for this extension.', { field: 'extension' });
  }
  return [...found];
}

export async function mimeByType(
  type: string,
): Promise<{ extensions: string[]; compressible: boolean | null; charset: string }> {
  const { types } = await loadIndex();
  const record = types.get(type.trim().toLowerCase());
  if (record === undefined) {
    throw new ToolError('unknown-type', 'This MIME type is not in the database, or has no file extension.', {
      field: 'type',
    });
  }
  return {
    extensions: [...(record.extensions ?? [])],
    compressible: record.compressible ?? null,
    charset: record.charset ?? '',
  };
}

export async function listMime(
  query: string,
): Promise<{ total: number; entries: Array<{ type: string; extensions: string }> }> {
  const { types } = await loadIndex();
  const wanted = query.trim().toLowerCase();
  const entries: Array<{ type: string; extensions: string }> = [];
  let total = 0;
  for (const [type, record] of types) {
    const extensions = record.extensions ?? [];
    if (wanted !== '' && !type.includes(wanted) && !extensions.some((extension) => extension.includes(wanted)))
      continue;
    total += 1;
    if (entries.length < MAX_LISTED) entries.push({ type, extensions: extensions.join(', ') });
  }
  return { total, entries };
}
