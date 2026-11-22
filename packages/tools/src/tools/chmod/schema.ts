import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const bit = () => v.optional(v.boolean(), false);

// The form shows booleans as checkboxes in schema order, so this is the order of the grid: owner, group, other.
// The nine bits are not a secret and are short, so every one is in the page URL.
export const calculateModeSpec = defineModeSpec({
  id: 'calculate',
  title: 'Calculate',
  input: v.object({
    ownerRead: bit(),
    ownerWrite: bit(),
    ownerExecute: bit(),
    groupRead: bit(),
    groupWrite: bit(),
    groupExecute: bit(),
    otherRead: bit(),
    otherWrite: bit(),
    otherExecute: bit(),
  }),
  output: v.object({ octal: v.string(), symbolic: v.string(), command: v.string() }),
  runsOn: 'browser',
  urlFields: [
    'ownerRead',
    'ownerWrite',
    'ownerExecute',
    'groupRead',
    'groupWrite',
    'groupExecute',
    'otherRead',
    'otherWrite',
    'otherExecute',
  ],
  example: {
    ownerRead: true,
    ownerWrite: true,
    ownerExecute: true,
    groupRead: true,
    groupExecute: true,
    otherRead: true,
    otherExecute: true,
  },
});

export const chmodSpec = defineToolSpec({
  slug: 'chmod',
  name: 'Chmod calculator',
  description:
    'Tick the read, write and execute permissions of the owner, the group and everyone else, and get the octal mode (755), the symbolic mode (rwxr-xr-x) and a chmod command. The special bits (setuid, setgid, sticky) are not covered.',
  category: 'devops',
  keywords: ['chmod', 'permissions', 'unix', 'linux', 'octal', 'symbolic', 'file mode', 'rwx'],
  aliases: [{ slug: 'chmod-calculator', mode: 'calculate' }],
  modes: [calculateModeSpec],
});
