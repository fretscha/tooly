import { describe, expect, test } from 'vitest';
import { listMime, mimeByExtension, mimeByType } from './mime.ts';

describe('mimeByExtension', () => {
  test('ignores a leading dot and case', async () => {
    await expect(mimeByExtension('.JSON')).resolves.toEqual(['application/json']);
    await expect(mimeByExtension('json')).resolves.toEqual(['application/json']);
  });

  test('ignores blanks around the extension', async () => {
    await expect(mimeByExtension(' mp4')).resolves.toEqual(['application/mp4', 'video/mp4']);
    await expect(mimeByExtension('\t.json \n')).resolves.toEqual(['application/json']);
  });

  test('returns every type that lists the extension', async () => {
    await expect(mimeByExtension('mp4')).resolves.toEqual(['application/mp4', 'video/mp4']);
  });

  test('refuses an unknown extension without echoing it', async () => {
    await expect(mimeByExtension('nopenope')).rejects.toThrow(
      expect.objectContaining({
        code: 'unknown-extension',
        field: 'extension',
        message: expect.not.stringContaining('nopenope') as unknown,
      }),
    );
  });

  test('does not find inherited object properties', async () => {
    for (const name of ['constructor', '__proto__', 'toString'])
      await expect(mimeByExtension(name)).rejects.toThrow(expect.objectContaining({ code: 'unknown-extension' }));
  });
});

describe('mimeByType', () => {
  test('describes a type, ignoring case', async () => {
    await expect(mimeByType('Image/JPEG')).resolves.toEqual({
      extensions: ['jpg', 'jpeg', 'jpe'],
      compressible: false,
      charset: '',
    });
    await expect(mimeByType('application/json')).resolves.toMatchObject({ compressible: true, charset: 'UTF-8' });
  });

  test('ignores blanks around the type', async () => {
    await expect(mimeByType(' application/json\n')).resolves.toMatchObject({ extensions: ['json', 'map'] });
  });

  test('answers null when the database does not say whether a type compresses', async () => {
    await expect(mimeByType('application/andrew-inset')).resolves.toEqual({
      extensions: ['ez'],
      compressible: null,
      charset: '',
    });
  });

  test('refuses an unknown type without echoing it', async () => {
    await expect(mimeByType('x/y')).rejects.toThrow(
      expect.objectContaining({
        code: 'unknown-type',
        field: 'type',
        message: expect.not.stringContaining('x/y') as unknown,
      }),
    );
    for (const name of ['constructor', '__proto__'])
      await expect(mimeByType(name)).rejects.toThrow(expect.objectContaining({ code: 'unknown-type' }));
  });
});

describe('listMime', () => {
  test('lists the first 200 types that have an extension, sorted', async () => {
    const all = await listMime('');
    expect(all.total).toBe(1015);
    expect(all.entries).toHaveLength(200);
    const types = all.entries.map((entry) => entry.type);
    expect(types).toEqual([...types].sort());
    expect(all.entries.every((entry) => entry.extensions.length > 0)).toBe(true);
  });

  test('matches a type or an extension as a substring, ignoring case', async () => {
    await expect(listMime('image/jpeg')).resolves.toEqual({
      total: 1,
      entries: [{ type: 'image/jpeg', extensions: 'jpg, jpeg, jpe' }],
    });
    const byExtension = await listMime('JPE');
    expect(byExtension.entries.map((entry) => entry.type)).toContain('image/jpeg');
    await expect(listMime('zzzzzz')).resolves.toEqual({ total: 0, entries: [] });
  });

  test('keeps counting beyond the 200 listed', async () => {
    const result = await listMime('application');
    expect(result.total).toBeGreaterThan(200);
    expect(result.entries).toHaveLength(200);
  });
});
