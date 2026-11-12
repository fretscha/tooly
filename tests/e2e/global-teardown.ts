import { rmSync } from 'node:fs';
import { STATIC_DIST } from './support/env.ts';

export default function globalTeardown(): void {
  rmSync(STATIC_DIST, { recursive: true, force: true });
}
