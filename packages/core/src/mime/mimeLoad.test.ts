import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('mime-db/db.json');
  vi.resetModules();
});

// In the browser the database is a chunk fetched on first use; one failed fetch must not break every later lookup.
test('a failed load of the database is tried again on the next lookup', async () => {
  let failing = true;
  let loads = 0;
  vi.doMock('mime-db/db.json', async (importOriginal) => {
    loads += 1;
    if (failing) throw new Error('chunk failed to load');
    return importOriginal();
  });
  vi.resetModules();
  const { mimeByExtension } = await import('./mime.ts');

  // Vitest wraps an error thrown by a mock factory, so only the rejection itself is asserted.
  await expect(mimeByExtension('json')).rejects.toThrow();
  expect(loads).toBe(1);
  failing = false;
  await expect(mimeByExtension('json')).resolves.toEqual(['application/json']);
  expect(loads).toBe(2);
});
