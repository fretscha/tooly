import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, staticDist } from './env.ts';

/** Builds apps/web for a plain static host (BASE_PATH=/) into STATIC_DIST, never into the shared apps/web/dist. */
const outDir = staticDist();
rmSync(outDir, { recursive: true, force: true });
const webDir = join(REPO_ROOT, 'apps', 'web');
const env = { ...process.env, BASE_PATH: '/', ASTRO_TELEMETRY_DISABLED: '1' };
for (const [command, args] of [
  ['pnpm', ['run', 'paraglide']],
  ['pnpm', ['exec', 'astro', 'build', '--outDir', outDir]],
] as const) {
  const result = spawnSync(command, args, { cwd: webDir, env, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`[e2e] static-host build failed: ${command} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}
const check = spawnSync('node', ['scripts/check-build.ts', outDir, '--base='], { cwd: webDir, stdio: 'inherit' });
if (check.status !== 0) process.exit(check.status ?? 1);
