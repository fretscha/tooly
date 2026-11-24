import * as asn1js from 'asn1js';
import { describe, expect, it, vi } from 'vitest';
import { MAX_NAME_CHARS } from './limits.ts';
import { distinguishedName, writtenHex, writtenOid } from './names.ts';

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

  describe('characters that would change what a reader sees (fix round 1)', () => {
    it.each([
      ['C1 control U+009B (8-bit CSI)', 'a\u009bb', 'a\\c2\\9bb'],
      ['C1 control U+0080', '\u0080x', '\\c2\\80x'],
      ['right-to-left override U+202E', 'evil‮txt.exe', 'evil\\e2\\80\\aetxt.exe'],
      ['Arabic letter mark U+061C', 'a؜b', 'a\\d8\\9cb'],
      ['left-to-right mark U+200E', 'a‎b', 'a\\e2\\80\\8eb'],
      ['right-to-left mark U+200F', 'a‏b', 'a\\e2\\80\\8fb'],
      ['isolate U+2066', 'a⁦b', 'a\\e2\\81\\a6b'],
      ['pop isolate U+2069', 'a⁩b', 'a\\e2\\81\\a9b'],
      ['line separator U+2028', 'a b', 'a\\e2\\80\\a8b'],
      ['paragraph separator U+2029', 'a b', 'a\\e2\\80\\a9b'],
      ['zero-width space U+200B', 'a​b', 'a\\e2\\80\\8bb'],
      ['zero-width joiner U+200D (format)', 'a‍b', 'a\\e2\\80\\8db'],
      ['soft hyphen U+00AD (format)', 'a­b', 'a\\c2\\adb'],
      ['byte order mark U+FEFF (format)', '﻿a', '\\ef\\bb\\bfa'],
      ['an unpaired surrogate', 'a\uD800b', 'a\\ef\\bf\\bdb'],
      ['the replacement character of invalid input', 'a�b', 'a\\ef\\bf\\bdb'],
    ])('escapes %s as its UTF-8 bytes', (_name, value, expected) => {
      expect(distinguishedName([[{ type: CN, value }]])).toBe(`CN=${expected}`);
    });

    it('keeps a surrogate pair, letters with marks and other scripts', () => {
      expect(distinguishedName([[{ type: CN, value: 'é 😀 Ελλάδα' }]])).toBe('CN=é 😀 Ελλάδα');
    });
  });

  describe('values that are not strings (fix round 1)', () => {
    it('writes an encoded value as #hex without escaping the #', () => {
      expect(distinguishedName([[{ type: '2.5.4.99', value: '#0403616263', encoded: true }]])).toBe(
        '2.5.4.99=#0403616263',
      );
      expect(distinguishedName([[{ type: CN, value: '#0403' }]])).toBe('CN=\\#0403');
    });
  });

  describe('length bound (final fix I-2)', () => {
    it('writes a name of exactly MAX_NAME_CHARS characters whole', () => {
      const value = 'x'.repeat(MAX_NAME_CHARS - 3);
      expect(distinguishedName([[{ type: CN, value }]])).toBe(`CN=${value}`);
    });

    it('cuts a longer name at MAX_NAME_CHARS characters and marks the cut with … alone', () => {
      const name = distinguishedName([[{ type: CN, value: 'x'.repeat(MAX_NAME_CHARS) }]]);
      expect(name).toBe(`CN=${'x'.repeat(MAX_NAME_CHARS - 3)}…`);
    });

    it('never splits an escape, a hex pair sequence or a surrogate pair', () => {
      for (const [ch, unit] of [
        ['\u0001', '\\01'],
        ['\u200b', '\\e2\\80\\8b'],
        [',', '\\,'],
        ['😀', '😀'],
      ] as const) {
        const name = distinguishedName([[{ type: CN, value: ch.repeat(MAX_NAME_CHARS) }]]);
        expect(name.endsWith('…'), ch).toBe(true);
        const body = name.slice('CN='.length, -1);
        expect(body.length).toBeLessThanOrEqual(MAX_NAME_CHARS - 3);
        expect(body.length).toBeGreaterThan(MAX_NAME_CHARS - 3 - unit.length);
        expect(body, ch).toBe(unit.repeat(body.length / unit.length));
      }
    });

    it('cuts an encoded value between hex pairs', () => {
      const value = `#${'ab'.repeat(MAX_NAME_CHARS)}`;
      const name = distinguishedName([[{ type: '2.5.4.99', value, encoded: true }]]);
      expect(name.endsWith('…')).toBe(true);
      expect(name.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
      expect(name.slice('2.5.4.99=#'.length, -1)).toMatch(/^(ab)+$/);
    });

    it('drops the RDNs that do not fit, most general last', () => {
      const rdns = Array.from({ length: 400 }, (_unused, i) => [{ type: OU, value: `u${String(i)}` }]);
      const name = distinguishedName(rdns);
      expect(name.startsWith('OU=u399,OU=u398,')).toBe(true);
      expect(name.endsWith('…')).toBe(true);
      expect(name.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
      expect(name).not.toContain('OU=u0,');
    });

    it('stops escaping once the bound is reached', () => {
      // Every invisible character above U+007F is escaped through the UTF-8 encoder; past the bound none may be.
      const encode = vi.spyOn(TextEncoder.prototype, 'encode');
      try {
        distinguishedName([[{ type: CN, value: '\u200b'.repeat(86_000) }]]);
        expect(encode.mock.calls.length).toBeGreaterThan(0);
        expect(encode.mock.calls.length).toBeLessThanOrEqual(MAX_NAME_CHARS / 9 + 1);
      } finally {
        encode.mockRestore();
      }
    });
  });
});

describe('writtenHex (follow-up N-1)', () => {
  it('writes the bytes as lower-case hex pairs', () => {
    expect(writtenHex(new Uint8Array([0x00, 0xff, 0x01]))).toBe('00ff01');
    expect(writtenHex(new Uint8Array())).toBe('');
  });

  it('writes MAX_NAME_CHARS / 2 bytes whole and cuts one more between pairs, with \u2026', () => {
    const fits = new Uint8Array(MAX_NAME_CHARS / 2).fill(0xab);
    expect(writtenHex(fits)).toBe('ab'.repeat(MAX_NAME_CHARS / 2));
    const over = new Uint8Array(MAX_NAME_CHARS / 2 + 1).fill(0xab);
    expect(writtenHex(over)).toBe(`${'ab'.repeat(MAX_NAME_CHARS / 2)}\u2026`);
  });

  it('converts only the bytes that are written, however long the input', () => {
    const huge = new Uint8Array(255_000).fill(0x5a);
    const pad = vi.spyOn(String.prototype, 'padStart');
    try {
      expect(writtenHex(huge)).toBe(`${'5a'.repeat(MAX_NAME_CHARS / 2)}\u2026`);
      expect(pad.mock.calls.length).toBeLessThanOrEqual(MAX_NAME_CHARS / 2 + 1);
    } finally {
      pad.mockRestore();
    }
  });
});

/** An OID node as a parse gives it (re-read from its own encoding). */
const oidNode = (value: string): asn1js.ObjectIdentifier => {
  const parsed = asn1js.fromBER(new asn1js.ObjectIdentifier({ value }).toBER()).result;
  if (!(parsed instanceof asn1js.ObjectIdentifier)) throw new Error('not an OID');
  return parsed;
};

const longOid = (arcs: number): string => `1.2.${'3.'.repeat(arcs - 1)}3`;

describe('writtenOid (follow-up N-1)', () => {
  it.each([
    ['1.2.840.10045.3.1.7'],
    ['2.5.4.3'],
    ['0.9.2342.19200300.100.1.25'],
    ['2.999.1'],
    // Arcs above 2^53 are kept by asn1js as base-128 digits only.
    ['1.2.1267650600228229401496703205376'],
    ['2.1267650600228229401496703205376.7'],
  ])('writes %s as the dotted form asn1js gives', (oid) => {
    const node = oidNode(oid);
    expect(writtenOid(node)).toBe(node.valueBlock.toString());
    expect(writtenOid(node)).toBe(oid);
  });

  it('puts a prefix in front, inside the bound', () => {
    expect(writtenOid(oidNode('1.3.36.3.3.2.8.1.1.7'), 'ECDSA ')).toBe('ECDSA 1.3.36.3.3.2.8.1.1.7');
    const label = writtenOid(oidNode(longOid(10_000)), 'ECDSA ');
    expect(label.startsWith('ECDSA 1.2.3.3.')).toBe(true);
    expect(label.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
  });

  it('cuts an OID of 125,000 arcs after the last whole arc that fits, without converting the rest', () => {
    const node = oidNode(longOid(125_000));
    const sids = node.valueBlock.value;
    // An arc far past the bound records any read of it.
    let lateRead = false;
    sids[100_000] = new Proxy(sids[100_000] as (typeof sids)[number], {
      get(target, key, receiver) {
        lateRead = true;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const full = vi.spyOn(node.valueBlock, 'toString');
    try {
      const label = writtenOid(node);
      expect(label.endsWith('\u2026')).toBe(true);
      expect(label.length).toBeLessThanOrEqual(MAX_NAME_CHARS + 1);
      expect(label.length).toBeGreaterThan(MAX_NAME_CHARS - 2);
      expect(label.slice(0, -1)).toMatch(/^1\.2(\.3)+$/);
      expect(full).not.toHaveBeenCalled();
      expect(lateRead).toBe(false);
    } finally {
      full.mockRestore();
    }
  });

  it('cuts a single arc of 10,000 base-128 digits without converting it to decimal', () => {
    const node = oidNode(`1.2.${(1n << 70_000n).toString()}`);
    const big = vi.spyOn(globalThis, 'BigInt');
    try {
      expect(writtenOid(node)).toBe('1.2\u2026');
      expect(big).not.toHaveBeenCalled();
    } finally {
      big.mockRestore();
    }
  });

  it('cuts in front of an arc that would not fit whole', () => {
    // 1,002 characters of arcs, then one arc of 30 digits: 1,002 + 31 is over the bound.
    const head = `1.2.${'3.'.repeat(497)}3`;
    expect(head.length).toBe(999);
    const node = oidNode(`${head}.12.${'9'.repeat(30)}`);
    expect(writtenOid(node)).toBe(`${head}.12\u2026`);
  });
});
