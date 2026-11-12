import { rmSync } from 'node:fs';

export default function globalTeardown(): void {
  const directory = process.env['E2E_STATIC_DIST'];
  if (!directory) return;
  try {
    rmSync(directory, { recursive: true, force: true });
  } catch (error) {
    // A leftover temp directory must not fail a finished run, but it must not go unnoticed either.
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[e2e] ${new Date().toISOString()} could not remove ${directory}: ${reason}`);
  }
}
