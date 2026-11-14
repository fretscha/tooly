import { compareSync, encodeBase64, hashSync } from 'bcryptjs';
import { ToolError } from '../errors.ts';
import { utf8Bytes } from '../crypto/encoding.ts';

export const BCRYPT_MIN_COST = 4;
export const BCRYPT_MAX_COST = 14;

/** The slice of Deps this module needs, so core never reaches for a global random source. */
export type PasswordSource = { randomBytes(n: number): Uint8Array };

const MAX_PASSWORD_BYTES = 72;
const SALT_BYTES = 16;
const HASH_PATTERN = /^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/;

// bcrypt silently ignores everything after byte 72, so two long passwords sharing a prefix would collide.
function assertPassword(password: string): void {
  if (utf8Bytes(password, 'password').length > MAX_PASSWORD_BYTES) {
    throw new ToolError('password-too-long', 'bcrypt uses at most the first 72 bytes of a password.', {
      field: 'password',
    });
  }
}

export function hashPassword(input: { password: string; cost: number }, deps: PasswordSource): string {
  const { password, cost } = input;
  if (!Number.isInteger(cost) || cost < BCRYPT_MIN_COST || cost > BCRYPT_MAX_COST) {
    throw new ToolError(
      'invalid-cost',
      `The cost must be a whole number from ${String(BCRYPT_MIN_COST)} to ${String(BCRYPT_MAX_COST)}.`,
      {
        field: 'cost',
      },
    );
  }
  assertPassword(password);
  // The library's own salt generator reads a global random source; the salt is built from the injected one instead.
  const salt = `$2b$${String(cost).padStart(2, '0')}$${encodeBase64(deps.randomBytes(SALT_BYTES), SALT_BYTES)}`;
  return hashSync(password, salt);
}

export function verifyPassword(input: { password: string; hash: string }): boolean {
  const { password, hash } = input;
  assertPassword(password);
  const match = HASH_PATTERN.exec(hash);
  if (!match) throw new ToolError('invalid-hash', 'The value is not a bcrypt hash.', { field: 'hash' });
  const cost = Number(match[1]);
  // Checked before any work: a hash with a huge cost would otherwise keep the worker busy for hours.
  if (cost > BCRYPT_MAX_COST) {
    throw new ToolError(
      'cost-too-high',
      `The hash asks for a cost above ${String(BCRYPT_MAX_COST)}, which is refused.`,
      {
        field: 'hash',
      },
    );
  }
  if (cost < BCRYPT_MIN_COST) throw new ToolError('invalid-hash', 'The value is not a bcrypt hash.', { field: 'hash' });
  return compareSync(password, hash);
}
