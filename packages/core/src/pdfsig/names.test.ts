import { describe, expect, it } from 'vitest';
import { distinguishedName } from './names.ts';

const CN = '2.5.4.3';
const O = '2.5.4.10';
const OU = '2.5.4.11';
const C = '2.5.4.6';

describe('distinguishedName', () => {
  it('writes the most specific RDN first, with short names for the known types', () => {
    const rdns = [[{ type: C, value: 'DE' }], [{ type: O, value: 'Tooly' }], [{ type: CN, value: 'Signer' }]];
    expect(distinguishedName(rdns)).toBe('CN=Signer,O=Tooly,C=DE');
  });

  it('names the other RFC 4514 types', () => {
    const rdns = [
      [{ type: '0.9.2342.19200300.100.1.25', value: 'org' }],
      [{ type: '2.5.4.7', value: 'Bern' }],
      [{ type: '2.5.4.8', value: 'BE' }],
      [{ type: '2.5.4.9', value: 'Main 1' }],
      [{ type: OU, value: 'Dev' }],
      [{ type: '0.9.2342.19200300.100.1.1', value: 'jd' }],
    ];
    expect(distinguishedName(rdns)).toBe('UID=jd,OU=Dev,STREET=Main 1,ST=BE,L=Bern,DC=org');
  });

  it('escapes , + " \\ < > ; anywhere', () => {
    expect(distinguishedName([[{ type: CN, value: 'a,b+c"d\\e<f>g;h' }]])).toBe('CN=a\\,b\\+c\\"d\\\\e\\<f\\>g\\;h');
  });

  it('escapes a leading # or space and a trailing space', () => {
    expect(distinguishedName([[{ type: CN, value: '#x' }]])).toBe('CN=\\#x');
    expect(distinguishedName([[{ type: CN, value: ' x ' }]])).toBe('CN=\\ x\\ ');
    expect(distinguishedName([[{ type: CN, value: 'x#y z' }]])).toBe('CN=x#y z');
  });

  it('escapes control characters as hex pairs and keeps other Unicode', () => {
    expect(distinguishedName([[{ type: CN, value: 'a\u0000b\u001fc\u007f' }]])).toBe('CN=a\\00b\\1fc\\7f');
    expect(distinguishedName([[{ type: CN, value: 'Zürich 東京' }]])).toBe('CN=Zürich 東京');
  });

  it('joins a multi-valued RDN with +', () => {
    const rdns = [
      [{ type: C, value: 'CH' }],
      [
        { type: CN, value: 'Jane' },
        { type: OU, value: 'Ops' },
      ],
    ];
    expect(distinguishedName(rdns)).toBe('CN=Jane+OU=Ops,C=CH');
  });

  it('writes an unknown type as its dotted OID', () => {
    expect(distinguishedName([[{ type: '2.5.4.99', value: 'x' }]])).toBe('2.5.4.99=x');
  });

  it('uses the registered descriptor of the attributes qualified certificates carry', () => {
    const rdns = [[{ type: '2.5.4.97', value: 'VATCH-123' }], [{ type: '2.5.4.5', value: 'PNOCH-1' }]];
    expect(distinguishedName(rdns)).toBe('serialNumber=PNOCH-1,organizationIdentifier=VATCH-123');
  });

  it('gives an empty string for an empty name', () => {
    expect(distinguishedName([])).toBe('');
  });
});
