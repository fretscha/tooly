export type Permissions = Record<
  | 'ownerRead'
  | 'ownerWrite'
  | 'ownerExecute'
  | 'groupRead'
  | 'groupWrite'
  | 'groupExecute'
  | 'otherRead'
  | 'otherWrite'
  | 'otherExecute',
  boolean
>;

const CLASSES = ['owner', 'group', 'other'] as const;
const BITS = [
  ['Read', 4, 'r'],
  ['Write', 2, 'w'],
  ['Execute', 1, 'x'],
] as const;

export function chmod(input: Permissions): { octal: string; symbolic: string; command: string } {
  let octal = '';
  let symbolic = '';
  for (const who of CLASSES) {
    let digit = 0;
    for (const [what, value, letter] of BITS) {
      const on = input[`${who}${what}`];
      if (on) digit += value;
      symbolic += on ? letter : '-';
    }
    octal += String(digit);
  }
  return { octal, symbolic, command: `chmod ${octal} path` };
}
