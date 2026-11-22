import { encodeBase64 } from '../base64.ts';
import { ToolError } from '../errors.ts';

// RFC 7617 forbids control characters in the user-id and the password.
// eslint-disable-next-line no-control-regex -- the control characters are what the pattern is for
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

export function basicAuthHeader(input: { username: string; password: string }): { header: string; token: string } {
  for (const field of ['username', 'password'] as const) {
    if (CONTROL_CHARACTER.test(input[field])) {
      throw new ToolError('invalid-characters', 'A control character is not allowed.', { field });
    }
  }
  // The first colon separates the two parts, so a colon in the user name would shift the password.
  if (input.username.includes(':')) {
    throw new ToolError('invalid-username', 'The user name may not contain a colon.', { field: 'username' });
  }
  const token = encodeBase64(new TextEncoder().encode(`${input.username}:${input.password}`));
  return { header: `Authorization: Basic ${token}`, token };
}
