import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ToolError } from '../errors.ts';
import { findSignatures, type RawSignature } from './byteRange.ts';
import { MAX_CMS_BYTES, MAX_DICT_SCAN_BYTES, MAX_GAP_BYTES, MAX_PDF_BYTES, MAX_SIGNATURES } from './limits.ts';

const enc = new TextEncoder();
const bytes = (s: string): Uint8Array => enc.encode(s);
const hex = (b: readonly number[]): string => b.map((x) => x.toString(16).padStart(2, '0')).join('');

interface Opts {
  /** Dictionary text before /ByteRange. */
  before?: string;
  /** Dictionary text between /ByteRange and the gap. */
  between?: string;
  /** The gap bytes, written verbatim. */
  gap?: string;
  /** Text after the gap, still inside the second range. */
  after?: string;
  /** Appended after the second range (an incremental update). */
  appended?: string;
  /** Writes the /ByteRange token and array from the real offsets. */
  format?: (a: string, b: string, c: string, d: string) => string;
}

// The array text depends on the offsets and the offsets on its length, so iterate until it settles.
function pdfWith(o: Opts = {}): Uint8Array {
  const format =
    o.format ??
    ((a, b, c, d) =>
      `/ByteRange [${a.padStart(10, '0')} ${b.padStart(10, '0')} ${c.padStart(10, '0')} ${d.padStart(10, '0')}]`);
  const gap = o.gap ?? `<${hex([0x30, 0x03, 0x02, 0x01, 0x05])}>`;
  const head = `%PDF-1.7\n<< ${o.before ?? ''} `;
  const mid = ` ${o.between ?? ''} `;
  const tail = ` ${o.after ?? ''} >>\n%%EOF\n`;
  let nums: [string, string, string, string] = ['0', '0', '0', '0'];
  for (let i = 0; i < 6; i++) {
    const b = head.length + format(...nums).length + mid.length;
    const c = b + gap.length;
    const d = tail.length;
    nums = ['0', String(b), String(c), String(d)];
  }
  return bytes(head + format(...nums) + mid + gap + tail + (o.appended ?? ''));
}

const raw = (text: string): Uint8Array => bytes(`%PDF-1.7\n${text}`);

describe('findSignatures', () => {
  it('reads one well-formed signature', () => {
    const file = pdfWith({ before: '/SubFilter /adbe.pkcs7.detached' });
    const [sig, ...rest] = findSignatures(file);
    expect(rest).toEqual([]);
    expect(sig?.index).toBe(1);
    expect(sig?.problem).toBe('');
    expect(sig?.subFilter).toBe('adbe.pkcs7.detached');
    expect(sig?.cms).toEqual(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]));
    expect(sig?.coversWholeFile).toBe(true);
    expect(sig?.bytesAfter).toBe(0);
    const text = new TextDecoder().decode(file);
    const gapStart = text.indexOf('<30');
    expect(sig?.ranges).toEqual([
      [0, gapStart],
      [gapStart + 12, file.length],
    ]);
  });

  it.each([
    ['no spaces', (a: string, b: string, c: string, d: string) => `/ByteRange[${a} ${b} ${c} ${d}]`],
    ['padded', (a: string, b: string, c: string, d: string) => `/ByteRange [ ${a} ${b} ${c} ${d} ]`],
    ['line breaks', (a: string, b: string, c: string, d: string) => `/ByteRange [${a}\n${b}\r\n${c}\n${d}\n]`],
  ])('accepts the %s array form', (_n, format) => {
    const [sig] = findSignatures(pdfWith({ format }));
    expect(sig?.problem).toBe('');
    expect(sig?.ranges).not.toBeNull();
  });

  it('accepts whitespace and lower-case digits in the hex string, rejects an odd digit count', () => {
    const [ok] = findSignatures(pdfWith({ gap: '<30 03\n02 01 0a>' }));
    expect(ok?.cms).toEqual(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x0a]));
    const [odd] = findSignatures(pdfWith({ gap: '<3003020>' }));
    expect(odd).toMatchObject({ problem: 'bad-contents', cms: null });
  });

  it('removes zero padding by the outer length, not by stripping zeros', () => {
    const padded = (b: number[], zeros: number): string => `<${hex(b)}${'00'.repeat(zeros)}>`;
    const [a] = findSignatures(pdfWith({ gap: padded([0x30, 0x03, 0x02, 0x01, 0x00], 6) }));
    expect(a?.cms).toEqual(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x00]));
    const long = [0x30, 0x82, 0x01, 0x00, ...new Array<number>(256).fill(7)];
    const [b] = findSignatures(pdfWith({ gap: padded(long, 4) }));
    expect(b?.cms).toEqual(new Uint8Array(long));
  });

  it('keeps every decoded byte of an indefinite-length blob', () => {
    // Inner end-of-contents pairs look like padding, so the end cannot be told without parsing.
    const blob = [0x30, 0x80, 0xa0, 0x80, 0x02, 0x01, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    const [sig] = findSignatures(pdfWith({ gap: `<${hex(blob)}>` }));
    expect(sig?.cms).toEqual(new Uint8Array(blob));
  });

  it('rejects a length that runs past the bytes, non-zero trailing bytes, empty and all-zero contents', () => {
    for (const gap of ['<30050102>', '<3003020105 07>', '<>', '<00000000>', '<1f03020105>', '<30850000000001>']) {
      const [sig] = findSignatures(pdfWith({ gap }));
      expect(sig, gap).toMatchObject({ problem: 'bad-contents', cms: null });
    }
  });

  it('rejects a gap that is not exactly one hex string', () => {
    for (const gap of ['(literal)', '<3003020105>x', ' <3003020105>', '<30zz>', '<3003>  <0201>']) {
      const [sig] = findSignatures(pdfWith({ gap }));
      expect(sig, gap).toMatchObject({ problem: 'bad-contents', cms: null });
    }
  });

  it('reports contents above the limit without throwing', () => {
    const digits = 2 * MAX_CMS_BYTES + 2;
    const [sig] = findSignatures(pdfWith({ gap: `<${'30'.repeat(digits / 2)}>` }));
    expect(sig).toMatchObject({ problem: 'contents-too-large', cms: null });
    expect(sig?.ranges).not.toBeNull();
  });

  describe('unusable ranges', () => {
    const n = (s: string): Uint8Array => raw(`<< /ByteRange [${s}] /Contents <3003020105> >> ${'x'.repeat(100)}`);
    it.each([
      ['first start not 0', '1 10 20 5'],
      ['second before first', '0 50 20 5'],
      ['overlap', '0 30 20 5'],
      ['b too large', '0 99999 100000 5'],
      ['d too large', '0 10 20 99999'],
      ['above 2^53', '0 10 20 9007199254740993'],
      ['huge digits', `0 10 20 ${'9'.repeat(400)}`],
      ['negative', '0 10 20 -5'],
      ['three numbers', '0 10 20'],
      ['five numbers', '0 10 20 5 1'],
      ['reals', '0 10 20 5.5'],
      ['letters', '0 10 20 x'],
      ['empty', ''],
    ])('%s', (_name, body) => {
      const [sig] = findSignatures(n(body));
      expect(sig).toMatchObject({ problem: 'bad-range', ranges: null, cms: null, bytesAfter: 0 });
    });

    it('also a missing array', () => {
      const [sig] = findSignatures(raw('<< /ByteRange 5 >>'));
      expect(sig).toMatchObject({ problem: 'bad-range', ranges: null });
    });
  });

  it('checks ranges before the gap', () => {
    const [sig] = findSignatures(raw('<< /ByteRange [1 2 3 4] /Contents (x) >>'));
    expect(sig?.problem).toBe('bad-range');
  });

  it('counts bytes appended after the second range', () => {
    const [sig] = findSignatures(pdfWith({ appended: '1 0 obj\n<< >>\nendobj\n' }));
    expect(sig).toMatchObject({ problem: '', coversWholeFile: false, bytesAfter: 21 });
  });

  describe('sub-filter', () => {
    it('is read before or after /ByteRange in the same dictionary', () => {
      const [a] = findSignatures(pdfWith({ before: '/SubFilter /ETSI.CAdES.detached' }));
      const [b] = findSignatures(pdfWith({ between: '/SubFilter /ETSI.CAdES.detached' }));
      expect(a?.subFilter).toBe('ETSI.CAdES.detached');
      expect(b?.subFilter).toBe('ETSI.CAdES.detached');
    });

    it('is empty when none is present, and decodes #xx escapes', () => {
      expect(findSignatures(pdfWith())[0]?.subFilter).toBe('');
      expect(findSignatures(pdfWith({ before: '/SubFilter /My#41Filter' }))[0]?.subFilter).toBe('MyAFilter');
    });

    it('is empty when the decoded name holds any byte outside 0x21-0x7e', () => {
      // Dropping such bytes would turn /adbe.pkcs7.detached#01 into a supported name.
      for (const name of ['adbe.pkcs7.detached#01', 'a#00b', 'a#80b', 'a#e9b', 'My#20Filter', 'a#7fb']) {
        expect(findSignatures(pdfWith({ before: `/SubFilter /${name}` }))[0]?.subFilter, name).toBe('');
      }
      // An unescaped control byte counts the same.
      expect(findSignatures(pdfWith({ before: '/SubFilter /adbe.pkcs7.detached\u0001' }))[0]?.subFilter).toBe('');
      expect(findSignatures(pdfWith({ before: '/SubFilter /adbe.pkcs7.detached#2e' }))[0]?.subFilter).toBe(
        'adbe.pkcs7.detached.',
      );
    });

    it('does not read the sub-filter of a neighbouring dictionary', () => {
      // Empty gap, but both tokens lie inside the declared first range, so the ranges count as usable.
      const br = '/ByteRange [0 600 600 0]';
      const one = `<< /SubFilter /first ${br} /Contents <00> >>`;
      const two = `<< ${br} /Contents <00> >>`;
      const three = `<< ${br} /Contents <00> /SubFilter /third >>`;
      const sigs = findSignatures(raw(`${one}\n${two}\n${three}\n${' '.repeat(700)}`));
      expect(sigs.map((s) => s.subFilter)).toEqual(['first', '', 'third']);
    });

    it('is found when /Contents comes before /ByteRange and is far longer than the window', () => {
      const head = '%PDF-1.7\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /Contents ';
      const gap = `<${'30'.repeat(12000)}>`;
      const array = (b: number, c: number, d: number): string =>
        `/ByteRange [0 ${String(b).padStart(10, '0')} ${String(c).padStart(10, '0')} ${String(d).padStart(10, '0')}]`;
      const tail = (b: number, c: number, d: number): string => ` ${array(b, c, d)} >>\n%%EOF\n`;
      const b = head.length;
      const c = b + gap.length;
      const d = tail(0, 0, 0).length;
      const file = bytes(head + gap + tail(b, c, d));
      expect(findSignatures(file)[0]).toMatchObject({ subFilter: 'adbe.pkcs7.detached', problem: 'bad-contents' });
    });

    it('ignores a sub-filter in a nested dictionary', () => {
      const [sig] = findSignatures(pdfWith({ before: '/Prop << /SubFilter /nested >>' }));
      expect(sig?.subFilter).toBe('');
    });

    describe('literal strings in the dictionary (final fix I-1)', () => {
      // PDF text strings: `<` and `>` are ordinary bytes inside ( ... ), and UTF-16BE letters carry them (о is 04 3E).
      const strings = [
        '(a > b)',
        '(see >> below)',
        '(x << y)',
        '(\u0004>\u0004:)',
        '(\u0004"\u0004>\u0004<)',
        '(\u0001>)',
        '(a (nested > ) b)',
        '(smile :\\) >> and \\( <<)',
        '(path C:\\\\)',
      ];

      it.each(strings)('reads the sub-filter past %j before /ByteRange', (text) => {
        const [sig] = findSignatures(pdfWith({ before: `/SubFilter /adbe.pkcs7.detached /Reason ${text}` }));
        expect(sig?.subFilter).toBe('adbe.pkcs7.detached');
      });

      it.each(strings)('reads the sub-filter past %j when the string comes first', (text) => {
        const [sig] = findSignatures(pdfWith({ before: `/Reason ${text} /SubFilter /adbe.pkcs7.detached` }));
        expect(sig?.subFilter).toBe('adbe.pkcs7.detached');
      });

      it.each(strings)('reads the sub-filter past %j after /ByteRange', (text) => {
        const [sig] = findSignatures(pdfWith({ after: `/Reason ${text} /SubFilter /adbe.pkcs7.detached` }));
        expect(sig?.subFilter).toBe('adbe.pkcs7.detached');
      });

      it('does not read a /SubFilter written inside a string', () => {
        const before = '/Reason (\\) /SubFilter /evil) /SubFilter /adbe.pkcs7.detached';
        expect(findSignatures(pdfWith({ before }))[0]?.subFilter).toBe('adbe.pkcs7.detached');
        const after = '/Reason (/SubFilter /evil) /SubFilter /adbe.pkcs7.detached';
        expect(findSignatures(pdfWith({ after }))[0]?.subFilter).toBe('adbe.pkcs7.detached');
      });
    });

    it('is found when the dictionary ends after a long contents string', () => {
      const gap = `<${'30'.repeat(8000)}>`;
      const [sig] = findSignatures(pdfWith({ before: '/SubFilter /adbe.pkcs7.detached', gap }));
      expect(sig?.subFilter).toBe('adbe.pkcs7.detached');
    });
  });

  it('refuses a /ByteRange that lies outside the ranges it declares', () => {
    const base = pdfWith({ before: '/SubFilter /adbe.pkcs7.detached' });
    const [first] = findSignatures(base);
    const b = first?.ranges?.[0][1] ?? 0;
    const c = first?.ranges?.[1][0] ?? 0;
    const d = (first?.ranges?.[1][1] ?? 0) - c;
    const forged = new Uint8Array([
      ...base,
      ...bytes(`<< /SubFilter /x.forged /ByteRange [0 ${String(b)} ${String(c)} ${String(d)}] >>\n`),
    ]);
    const sigs = findSignatures(forged);
    expect(sigs).toHaveLength(2);
    expect(sigs[0]).toMatchObject({ problem: '', subFilter: 'adbe.pkcs7.detached' });
    expect(sigs[0]?.cms).not.toBeNull();
    expect(sigs[1]).toMatchObject({ problem: 'bad-range', ranges: null, cms: null, subFilter: '', bytesAfter: 0 });
  });

  it('keeps two ordinary signatures usable', () => {
    const num = (n: number): string => String(n).padStart(10, '0');
    const head = '%PDF-1.7\n';
    const dict = (b: number, c: number, d: number): [string, string] => [
      `<< /SubFilter /s /ByteRange [0 ${num(b)} ${num(c)} ${num(d)}] /Contents `,
      ' >>\n',
    ];
    const gap = '<3003020105>';
    const [pre, post] = dict(0, 0, 0);
    const size = head.length + 2 * (pre.length + gap.length + post.length);
    const b1 = head.length + pre.length;
    const c1 = b1 + gap.length;
    const b2 = head.length + pre.length + gap.length + post.length + pre.length;
    const c2 = b2 + gap.length;
    const text = head + dict(b1, c1, size - c1).join(gap) + dict(b2, c2, size - c2).join(gap);
    const sigs = findSignatures(bytes(text));
    expect(sigs.map((s) => s.problem)).toEqual(['', '']);
    expect(sigs.map((s) => s.coversWholeFile)).toEqual([true, true]);
  });

  it('numbers signatures in order of appearance', () => {
    const sigs = findSignatures(raw('<< /ByteRange [0 1 2 3] >> << /ByteRange [0 1 2 3] >>'));
    expect(sigs.map((s) => s.index)).toEqual([1, 2]);
  });

  it('does not treat a longer name as /ByteRange', () => {
    expect(findSignatures(raw('<< /ByteRangeX [0 1 2 3] >>'))).toEqual([]);
  });

  describe('limits and errors', () => {
    it('stays correct and bounded with the most tokens allowed followed by many hex-string chunks', () => {
      const head = '%PDF-1.7\n';
      const tok = (n: number): string => `<< /ByteRange [0 ${String(n)} ${String(n)} 0] `;
      const prefix = head + tok(9_999_999).repeat(MAX_SIGNATURES);
      const chunk = `<${' '.repeat(4094)}>`;
      const body = chunk
        .repeat(Math.ceil((10_485_760 - prefix.length) / chunk.length))
        .slice(0, 10_485_760 - prefix.length);
      const sigs = findSignatures(bytes(prefix + body));
      expect(sigs).toHaveLength(MAX_SIGNATURES);
      for (const s of sigs) expect(s).toMatchObject({ subFilter: '', problem: 'bad-contents', cms: null });
    });

    it('gives matches that share one gap the same cms', () => {
      const num = (n: number): string => String(n).padStart(10, '0');
      const entry = (b: number, c: number, d: number): string => `<< /ByteRange [0 ${num(b)} ${num(c)} ${num(d)}] >>\n`;
      const head = '%PDF-1.7\n';
      const pre = head.length + 3 * entry(0, 0, 0).length;
      const gap = '<3003020105>';
      const tail = '\n%%EOF\n';
      const text = head + entry(pre, pre + gap.length, tail.length).repeat(3) + gap + tail;
      const sigs = findSignatures(bytes(text));
      expect(sigs).toHaveLength(3);
      for (const s of sigs) expect(s.cms).toEqual(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]));
      // A consumer changing one signature's bytes must not change another's.
      expect(sigs[0]?.cms).not.toBe(sigs[1]?.cms);
    });

    it('refuses a gap that overlaps an earlier distinct gap without reading it', () => {
      // Signature gaps of a real PDF never overlap; the outer gap is read first, so the inner one is not read at all.
      const num = (n: number): string => String(n).padStart(10, '0');
      const entry = (b: number, c: number, d: number): string => `<< /ByteRange [0 ${num(b)} ${num(c)} ${num(d)}] >>\n`;
      const head = '%PDF-1.7\n';
      const outerStart = head.length + 2 * entry(0, 0, 0).length;
      const body = '<xx<3003020105>yy>';
      const outerEnd = outerStart + body.length;
      const innerStart = outerStart + 3;
      const innerEnd = innerStart + '<3003020105>'.length;
      const tail = '\n%%EOF\n';
      const size = outerEnd + tail.length;
      const text = head + entry(outerStart, outerEnd, size - outerEnd) + entry(innerStart, innerEnd, size - innerEnd);
      const sigs = findSignatures(bytes(text + body + tail));
      expect(sigs).toHaveLength(2);
      expect(sigs[0]).toMatchObject({ problem: 'bad-contents', cms: null });
      expect(sigs[1]).toMatchObject({ problem: 'bad-contents', cms: null });
      expect(sigs[1]?.ranges).not.toBeNull();
    });

    it('gives up the sub-filter, not the signature, when the look-around is out of budget', () => {
      const ranges = '/ByteRange [0 2000000 2000000 0]';
      const build = (padding: number): Uint8Array =>
        bytes(`%PDF-1.7\n<< ${ranges} /Pad <${' '.repeat(padding)}> /SubFilter /late >>${' '.repeat(2_000_000)}`);
      expect(findSignatures(build(100_000))[0]).toMatchObject({ subFilter: 'late', problem: 'bad-contents' });
      expect(findSignatures(build(1_060_000))[0]).toMatchObject({ subFilter: '', problem: 'bad-contents' });
    });

    it('answers an empty-hex-string flood without a sub-filter', () => {
      const prefix = `%PDF-1.7\n${'<< /ByteRange [0 10485760 10485760 0] '.repeat(MAX_SIGNATURES)}`;
      const file = bytes(
        prefix + '<>'.repeat(Math.ceil((10_485_760 - prefix.length) / 2)).slice(0, 10_485_760 - prefix.length),
      );
      const sigs = findSignatures(file);
      expect(sigs).toHaveLength(MAX_SIGNATURES);
      for (const s of sigs) expect(s).toMatchObject({ subFilter: '', problem: 'bad-contents', cms: null });
    });

    describe('work bound on 10 MiB hostile inputs', () => {
      // Bytes read or skipped, counted where they are read: the main scan reads the file about once, each match may
      // spend its look-around allowance plus the 256-byte array window, and each distinct gap is read once. Gaps that
      // are read never overlap, so together they cost at most the file length. The constant covers the %PDF- search
      // (1,024 bytes) and two bytes per match read twice at a window's edge.
      const bound = (file: Uint8Array, distinctGaps: number): number =>
        file.length +
        MAX_SIGNATURES * (MAX_DICT_SCAN_BYTES + 256) +
        Math.min(distinctGaps * MAX_GAP_BYTES, file.length) +
        1024 +
        2 * MAX_SIGNATURES;
      const SIZE = 10_485_760;
      const tok = '<< /ByteRange [0 10485760 10485760 0] ';
      const chunk = (n: number): string => `<${' '.repeat(n - 2)}>`;
      const fill = (unit: string, n: number): string => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
      const head = '%PDF-1.7\n';
      const num = (n: number): string => String(n).padStart(10, '0');
      const entry = (b: number, c: number, d: number): string => `<< /ByteRange [0 ${num(b)} ${num(c)} ${num(d)}] >>\n`;
      const entryLength = entry(0, 0, 0).length;
      const check = (text: string, distinctGaps: number, tight?: number): RawSignature[] => {
        const file = bytes(text);
        expect(file.length).toBe(SIZE);
        const work = { bytes: 0 };
        const sigs = findSignatures(file, { work });
        expect(sigs).toHaveLength(MAX_SIGNATURES);
        // At least one full pass: the counter sees the main scan, so a small total cannot come from not counting.
        expect(work.bytes).toBeGreaterThanOrEqual(file.length);
        expect(work.bytes).toBeLessThanOrEqual(bound(file, distinctGaps));
        if (tight !== undefined) expect(work.bytes).toBeLessThanOrEqual(tight);
        return sigs;
      };
      const after = (prefix: string, unit: string): string => prefix + fill(unit, SIZE - prefix.length);

      it('(a) all tokens then <> repeated', () => {
        check(after(head + tok.repeat(MAX_SIGNATURES), '<>'), 0);
      });

      it('(b) all tokens then 4,096-byte hex chunks', () => {
        check(after(head + tok.repeat(MAX_SIGNATURES), chunk(4096)), 0);
      });

      it('(c) one << at offset 9, hex chunks, then all tokens with no << of their own', () => {
        const tokens = '/ByteRange [0 10485760 10485760 0] '.repeat(MAX_SIGNATURES);
        check(`${head}<<${fill(chunk(4096), SIZE - head.length - 2 - tokens.length)}${tokens}`, 0);
      });

      it('(d) all matches sharing one gap of about 1 MiB of "0 "', () => {
        const gap = `<${fill('0 ', 1_000_000)}>`;
        const b = head.length + MAX_SIGNATURES * entryLength;
        const c = b + gap.length;
        const sigs = check(after(head + entry(b, c, SIZE - c).repeat(MAX_SIGNATURES) + gap, ' '), 1);
        for (const s of sigs) expect(s.problem).toBe('bad-contents');
      });

      it('(e) different gaps for all matches with the same start and ends two bytes apart', () => {
        const b = head.length + MAX_SIGNATURES * entryLength;
        const body = `<${fill('0 ', 1_000_000)}>${' >'.repeat(MAX_SIGNATURES - 1)}`;
        const entries = Array.from({ length: MAX_SIGNATURES }, (_unused, i) => {
          const c = b + 1_000_002 + 2 * i;
          return entry(b, c, SIZE - c);
        }).join('');
        // The dictionaries are a few bytes each, so the look-around allowance does not hide the gap reads: only the
        // first gap is read; the 49 that overlap it are not.
        const sigs = check(after(head + entries + body, ' '), MAX_SIGNATURES, 2 * SIZE + MAX_SIGNATURES * 1024);
        for (const s of sigs) expect(s).toMatchObject({ problem: 'bad-contents', cms: null });
      });
      it('(f) one << then all tokens, then /SubFilterX repeated', () => {
        const sigs = check(
          after(`${head}<<${' /ByteRange [0 10485760 10485760 0] '.repeat(MAX_SIGNATURES)}`, '/SubFilterX'),
          0,
        );
        for (const s of sigs) expect(s.subFilter).toBe('');
      });

      it('(g) all tokens then > repeated', () => {
        check(after(head + tok.repeat(MAX_SIGNATURES), '>'), 0);
      });

      it('(h) all tokens then / repeated', () => {
        check(after(head + tok.repeat(MAX_SIGNATURES), '/'), 0);
      });

      it('(i) all tokens then ( repeated', () => {
        check(after(head + tok.repeat(MAX_SIGNATURES), '('), 0);
      });

      it('(j) one << then all tokens, then a long backslash run before each )', () => {
        const tokens = '/ByteRange [0 10485760 10485760 0] '.repeat(MAX_SIGNATURES);
        check(after(`${head}<<${fill(`${'\\'.repeat(4095)})`, 1_000_000)}${tokens}`, `${'\\'.repeat(4095)})`), 0);
      });
    });

    it('refuses a gap above the byte bound for every match without scanning it', () => {
      const n10 = (n: number): string => String(n).padStart(10, '0');
      const entry = (b: number, c: number, d: number): string => `<< /ByteRange [0 ${n10(b)} ${n10(c)} ${n10(d)}] >>\n`;
      const prefix = '%PDF-1.7\n'.length + MAX_SIGNATURES * entry(0, 0, 0).length;
      const gap = `<${' '.repeat(MAX_GAP_BYTES + 100)}>`;
      const b = prefix;
      const c = b + gap.length;
      const tail = '\n%%EOF\n';
      const d = tail.length;
      const text = `%PDF-1.7\n${entry(b, c, d).repeat(MAX_SIGNATURES)}${gap}${tail}`;
      const sigs = findSignatures(bytes(text));
      expect(sigs).toHaveLength(MAX_SIGNATURES);
      for (const s of sigs) expect(s).toMatchObject({ problem: 'contents-too-large', cms: null });
    });

    it('returns [] without /ByteRange', () => {
      expect(findSignatures(raw('1 0 obj << >> endobj'))).toEqual([]);
    });

    it('accepts exactly the maximum number of matches and refuses one more', () => {
      const entry = '<< /ByteRange [0 1 2 3] >>\n';
      expect(findSignatures(raw(entry.repeat(MAX_SIGNATURES)))).toHaveLength(MAX_SIGNATURES);
      expect(() => findSignatures(raw(entry.repeat(MAX_SIGNATURES + 1)))).toThrow(
        expect.objectContaining({ name: 'ToolError', code: 'too-many-signatures', field: 'data' }),
      );
    });

    it('requires %PDF- in the first 1,024 bytes', () => {
      expect(() => findSignatures(bytes('hello'))).toThrow(
        expect.objectContaining({ code: 'not-a-pdf', field: 'data' }),
      );
      const late = bytes(`${' '.repeat(1020)}%PDF-1.7`);
      expect(() => findSignatures(late)).toThrow(expect.objectContaining({ code: 'not-a-pdf' }));
      const edge = bytes(`${' '.repeat(1019)}%PDF-1.7`);
      expect(findSignatures(edge)).toEqual([]);
    });

    it('refuses a file above the size limit', () => {
      const big = new Uint8Array(MAX_PDF_BYTES + 1);
      big.set(bytes('%PDF-1.7'));
      expect(() => findSignatures(big)).toThrow(expect.objectContaining({ code: 'file-too-large', field: 'data' }));
      expect(findSignatures(big.subarray(0, MAX_PDF_BYTES))).toEqual([]);
    });
  });

  it('never throws anything but the three ToolError codes', () => {
    const allowed = new Set(['not-a-pdf', 'file-too-large', 'too-many-signatures']);
    const fragment = fc.oneof(
      fc.uint8Array({ maxLength: 40 }),
      fc
        .array(fc.oneof(fc.nat(), fc.constantFrom('-1', '1.5', 'x', '99999999999999999999')), { maxLength: 6 })
        .map((xs) => bytes(` /ByteRange [${xs.join(' ')}] `)),
      fc
        .constantFrom('<<', '>>', '<', '>', '/SubFilter', '/SubFilter /a#', '(', '/ByteRange', '/ByteRange[')
        .map(bytes),
    );
    fc.assert(
      fc.property(fc.array(fragment, { maxLength: 30 }), fc.boolean(), (parts, withHeader) => {
        const body = parts.flatMap((p) => [...p]);
        const file = new Uint8Array([...(withHeader ? bytes('%PDF-') : []), ...body]);
        try {
          for (const s of findSignatures(file)) {
            if (s.ranges) expect(s.ranges[1][1]).toBeLessThanOrEqual(file.length);
          }
        } catch (e) {
          expect(e).toBeInstanceOf(ToolError);
          expect(allowed.has((e as ToolError).code)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});
