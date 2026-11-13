import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { estimateWrittenLength } from './estimate.ts';
import { convertFormat, validateFormat, type FormatId } from './format.ts';
import { estimateXmlLength, readXmlOrdered, stringifyXml } from './xml.ts';

const conv = (from: FormatId, to: FormatId, text: string, indent = 0) => convertFormat({ from, to, text, indent });
const failure = (code: string) => expect.objectContaining({ code }) as unknown;

describe('XML in convertFormat', () => {
  it('XML to JSON keeps text as strings and attributes under @_', () => {
    expect(JSON.parse(conv('xml', 'json', '<note id="1"><to>Ada</to><n>007</n></note>'))).toEqual({
      note: { '@_id': '1', to: 'Ada', n: '007' },
    });
  });

  it('keeps booleans and numbers as text', () => {
    expect(JSON.parse(conv('xml', 'json', '<r><a>true</a><b>1e3</b><c x="12"/></r>'))).toEqual({
      r: { a: 'true', b: '1e3', c: { '@_x': '12' } },
    });
  });

  it('repeated elements become a list; mixed text uses #text', () => {
    expect(JSON.parse(conv('xml', 'json', '<r><i>a</i><i>b</i><p x="1">t</p></r>'))).toEqual({
      r: { i: ['a', 'b'], p: { '@_x': '1', '#text': 't' } },
    });
  });

  it('drops the declaration, comments and processing instructions, merges CDATA into text', () => {
    const xml = '<?xml version="1.0"?><!-- c --><r><?pi x?><a><![CDATA[x<y]]></a></r>';
    expect(JSON.parse(conv('xml', 'json', xml))).toEqual({ r: { a: 'x<y' } });
  });

  it('decodes the five predefined entities and character references, and nothing else', () => {
    const xml = '<a k="&lt;&#65;&#x42;">&amp;&lt;&gt;&quot;&apos;&#x1F600;&nbsp;&foo;&amp;lt;</a>';
    expect(JSON.parse(conv('xml', 'json', xml))).toEqual({
      a: { '@_k': '<AB', '#text': '&<>"\'😀&nbsp;&foo;&lt;' },
    });
  });

  it('JSON to XML and back', () => {
    const json = '{"note":{"@_id":"1","to":"Ada","tags":{"tag":["a","b"]}}}';
    expect(JSON.parse(conv('xml', 'json', conv('json', 'xml', json, 2)))).toEqual(JSON.parse(json));
  });

  it('writes numbers, booleans, null and empty strings', () => {
    expect(conv('json', 'xml', '{"r":{"n":1.5,"b":true,"z":null,"e":"","i":[1,2]}}')).toBe(
      '<r><n>1.5</n><b>true</b><z/><e/><i>1</i><i>2</i></r>',
    );
  });

  it('markup characters are escaped', () => {
    expect(conv('json', 'xml', '{"a":"<b> & \\"c\\""}')).toContain('&lt;b&gt; &amp;');
    expect(conv('json', 'xml', '{"a":{"@_k":"<\\"&>"}}')).toBe('<a k="&lt;&quot;&amp;&gt;"/>');
  });

  it('formatting XML keeps comments, CDATA, the declaration and element order', () => {
    const out = conv('xml', 'xml', '<?xml version="1.0"?><a><b>1</b><!-- c --><![CDATA[x<y]]><d/></a>', 2);
    expect(out).toContain('<?xml version="1.0"?>');
    expect(out).toContain('\n  <b>1</b>');
    expect(out).toContain('<!-- c -->');
    expect(out).toContain('<![CDATA[x<y]]>');
    expect(out.indexOf('<b>')).toBeLessThan(out.indexOf('<d'));
  });

  it('formatting leaves entity references and attribute order as written', () => {
    expect(conv('xml', 'xml', '<a z="1" y="&lt;">t &amp; &#65; &nbsp;</a>')).toBe(
      '<a z="1" y="&lt;">t &amp; &#65; &nbsp;</a>',
    );
  });

  it('known library limit: processing instruction data and the DOCTYPE are dropped when formatting', () => {
    expect(conv('xml', 'xml', '<!DOCTYPE r><r><?pi data?></r>')).toBe('<r><?pi?></r>');
  });

  it('indent 0 minifies', () => {
    expect(conv('xml', 'xml', '<a>\n  <b>1</b>\n</a>', 0)).toBe('<a><b>1</b></a>');
  });

  it('indents by the requested width', () => {
    expect(conv('xml', 'xml', '<a><b><c/></b></a>', 3)).toBe('<a>\n   <b>\n      <c/>\n   </b>\n</a>');
  });

  it('accepts namespaced names and attributes', () => {
    const json = '{"x:r":{"@_xmlns:x":"urn:a","x:c":"1"}}';
    expect(conv('json', 'xml', json)).toBe('<x:r xmlns:x="urn:a"><x:c>1</x:c></x:r>');
    expect(JSON.parse(conv('xml', 'json', conv('json', 'xml', json)))).toEqual(JSON.parse(json));
  });

  it('XML has a single root object, so CSV output refuses it as not tabular', () => {
    const xml = '<r><i><a>1</a></i><i><a>2</a></i></r>';
    expect(() => convertFormat({ from: 'xml', to: 'csv', text: xml, indent: 2 })).toThrow(failure('not-tabular'));
    // A list can be reached by converting through JSON and picking the list out.
    const list = JSON.stringify((JSON.parse(conv('xml', 'json', xml)) as { r: { i: unknown } }).r.i);
    expect(convertFormat({ from: 'json', to: 'csv', text: list, indent: 2 })).toBe('a\r\n1\r\n2');
  });

  it('converts between XML and the other formats', () => {
    expect(conv('xml', 'yaml', '<a><b>1</b></a>')).toBe('a:\n  b: "1"\n');
    expect(conv('yaml', 'xml', 'a:\n  b: 1\n')).toBe('<a><b>1</b></a>');
  });
});

describe('XML input errors', () => {
  it.each([
    ['entity bomb', '<!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]><l>&b;</l>'],
    ['external entity', '<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>'],
    ['parameter entity', '<!DOCTYPE r [<!ENTITY % p SYSTEM "http://localhost/x.dtd">%p;]><r/>'],
    ['lower-case declaration', '<!DOCTYPE r [<!entity x "y">]><r>&x;</r>'],
    ['unclosed tag', '<a><b></a>'],
    ['two roots', '<a/><b/>'],
    ['two roots with one name', '<a/><a/>'],
    ['text outside the root', 'x<a/>'],
    ['bare ampersand', '<a>a & b</a>'],
    ['empty', ''],
    ['only a declaration', '<?xml version="1.0"?>'],
    ['__proto__ element', '<r><__proto__><a/></__proto__></r>'],
    ['constructor element', '<constructor/>'],
    ['prototype element', '<r><prototype/></r>'],
    ['toString element', '<r><toString/></r>'],
  ])('%s is invalid XML', (_n, xml) => {
    for (const to of ['json', 'xml'] as const) {
      expect(() => conv('xml', to, xml)).toThrow(failure('invalid-xml'));
    }
    expect(validateFormat('xml', xml).valid).toBe(false);
  });

  it('never expands or resolves entities, and the error does not echo the input', () => {
    const secret = '/etc/passwd-marker-9f3a';
    const xml = `<!DOCTYPE r [<!ENTITY x SYSTEM "file://${secret}">]><r>&x;</r>`;
    let message = '';
    try {
      conv('xml', 'json', xml);
    } catch (cause) {
      message = (cause as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(secret);
    expect(validateFormat('xml', xml).errors[0]).toMatchObject({ line: 1, column: expect.any(Number) as unknown });
  });

  it('refuses an entity declaration even inside a comment', () => {
    expect(validateFormat('xml', '<a><!-- <!ENTITY x "y"> --></a>').valid).toBe(false);
  });

  it('reports line and column without echoing tag names', () => {
    const result = validateFormat('xml', '<?xml version="1.0"?>\n<secret>\n <b>\n</secret>');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatchObject({ line: 4, column: expect.any(Number) as unknown });
    expect(result.errors[0]?.message).not.toContain('secret');
  });

  it('accepts valid input', () => {
    expect(validateFormat('xml', '<?xml version="1.0"?><a x="1"><b/>t</a>')).toEqual({ valid: true, errors: [] });
  });

  it('does not touch Object.prototype for hostile names', () => {
    const xml = '<r __proto__="p" constructor="c" prototype="x" toString="t"><a __proto__="1"/></r>';
    const json = JSON.parse(conv('xml', 'json', xml)) as { r: Record<string, unknown> };
    expect(Object.keys(json.r).sort()).toEqual(['@___proto__', '@_constructor', '@_prototype', '@_toString', 'a']);
    expect(Object.getPrototypeOf(json.r)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['p']).toBeUndefined();
    expect(Object.getOwnPropertyNames(Object.prototype)).not.toContain('@___proto__');
    // The attribute survives a trip through the writer as an ordinary attribute.
    expect(conv('xml', 'xml', xml)).toContain('__proto__="p"');
    expect(JSON.parse(conv('xml', 'json', conv('json', 'xml', JSON.stringify(json)))) as unknown).toEqual(json);
  });

  it('refuses element names that would hit Object.prototype when writing', () => {
    for (const name of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
      expect(() => conv('json', 'xml', `{"r":{${JSON.stringify(name)}:1}}`)).toThrow(failure('unrepresentable-value'));
    }
    expect(() => conv('json', 'xml', '{"__proto__":{"a":1}}')).toThrow(failure('unrepresentable-value'));
    expect(({} as Record<string, unknown>)['a']).toBeUndefined();
  });

  it('refuses nesting beyond the maximum without crashing', () => {
    for (const depth of [300, 200_000]) {
      const xml = '<a>'.repeat(depth) + '</a>'.repeat(depth);
      expect(() => conv('xml', 'json', xml)).toThrow(failure('invalid-xml'));
      expect(() => conv('xml', 'xml', xml)).toThrow(failure('invalid-xml'));
      expect(validateFormat('xml', xml).valid).toBe(false);
    }
  });

  it('accepts nesting at the maximum', () => {
    const xml = '<a>'.repeat(250) + '</a>'.repeat(250);
    expect(validateFormat('xml', xml).valid).toBe(true);
    expect(conv('xml', 'xml', xml)).toBe(`${'<a>'.repeat(249)}<a/>${'</a>'.repeat(249)}`);
  });
});

describe('XML output errors', () => {
  it.each([
    ['a list root', '[1]'],
    ['two root keys', '{"a":1,"b":2}'],
    ['a list under the root key', '{"a":[1,2]}'],
    ['a scalar root', '1'],
    ['an invalid element name', '{"1a b":1}'],
    ['an invalid attribute name', '{"a":{"@_x y":"1"}}'],
    ['an empty attribute name', '{"a":{"@_":"1"}}'],
    ['a nested list', '{"a":{"b":[[1]]}}'],
    ['an object attribute', '{"a":{"@_x":{"y":1}}}'],
    ['a list text node', '{"a":{"#text":[1]}}'],
    ['a control character', '{"a":"\\u0001"}'],
    ['a lone surrogate', '{"a":"\\ud800"}'],
  ])('%s cannot be written as XML', (_n, json) => {
    expect(() => conv('json', 'xml', json)).toThrow(failure('unrepresentable-value'));
  });

  it('deep indentation is refused before writing', () => {
    const xml = '<a>'.repeat(200) + '<b/>'.repeat(60_000) + '</a>'.repeat(200);
    expect(() => conv('xml', 'xml', xml, 8)).toThrow(failure('output-too-large'));
    expect(() => conv('xml', 'json', xml, 0)).not.toThrow();
  });

  it('refuses a deep JSON value written as XML', () => {
    const json =
      '{"k":'.repeat(200) + '{"b":[' + Array.from({ length: 60_000 }, () => '{}').join(',') + ']}' + '}'.repeat(200);
    expect(() => conv('json', 'xml', json, 8)).toThrow(failure('output-too-large'));
  });
});

const name = fc.stringMatching(/^[a-z]{1,5}$/);
// Text with no leading or trailing whitespace, since the reader trims it.
const text = fc
  .stringMatching(/^[a-z0-9<>&"' ]{1,8}$/)
  .map((s) => s.trim())
  .filter((s) => s.length > 0);
const escapeText = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

interface Tree {
  name: string;
  attrs: Array<[string, string]>;
  body: string | Tree[];
}
const tree: fc.Arbitrary<Tree> = fc.letrec<{ node: Tree }>((tie) => ({
  node: fc.record({
    name,
    attrs: fc.uniqueArray(fc.tuple(name, text), { maxLength: 2, selector: ([n]) => n }),
    body: fc.oneof({ depthSize: 'small' }, text, fc.array(tie('node'), { maxLength: 3 })),
  }),
})).node;
const render = (t: Tree): string => {
  const attrs = t.attrs.map(([n, v]) => ` ${n}="${escapeText(v)}"`).join('');
  const body = typeof t.body === 'string' ? escapeText(t.body) : t.body.map(render).join('');
  return `<${t.name}${attrs}>${body}</${t.name}>`;
};

describe('XML properties', () => {
  it('xml to json to xml to json is stable', () => {
    fc.assert(
      fc.property(tree, fc.integer({ min: 0, max: 4 }), (t, indent) => {
        const first = conv('xml', 'json', render(t));
        const second = conv('xml', 'json', conv('json', 'xml', first, indent));
        expect(second).toBe(first);
      }),
    );
  });

  it('formatting is idempotent and keeps the data', () => {
    fc.assert(
      fc.property(tree, fc.integer({ min: 0, max: 4 }), (t, indent) => {
        const once = conv('xml', 'xml', render(t), indent);
        expect(conv('xml', 'xml', once, indent)).toBe(once);
        expect(conv('xml', 'json', once)).toBe(conv('xml', 'json', render(t)));
      }),
    );
  });

  it('the estimate is never below the real length (JSON side and XML side)', () => {
    fc.assert(
      fc.property(tree, fc.integer({ min: 0, max: 8 }), (t, indent) => {
        const xml = render(t);
        const written = conv('xml', 'xml', xml, indent);
        const ordered = readXmlOrdered(xml);
        if ('error' in ordered) throw new Error('generated XML must be valid');
        expect(estimateXmlLength(ordered.nodes, indent, false)).toBeGreaterThanOrEqual(written.length);

        const value = JSON.parse(conv('xml', 'json', xml)) as unknown;
        const asMap = (v: unknown): unknown =>
          Array.isArray(v)
            ? v.map(asMap)
            : v !== null && typeof v === 'object'
              ? new Map(Object.entries(v).map(([k, item]) => [k, asMap(item)]))
              : v;
        const tolerant = asMap(value);
        expect(estimateWrittenLength(tolerant, 'xml', indent)).toBeGreaterThanOrEqual(
          stringifyXml(tolerant, indent).length,
        );
      }),
    );
  });

  it('the estimate covers escaping, attributes, comments, CDATA and mixed content', () => {
    const xml =
      '<?xml version="1.0"?><r a="&quot;&amp;" b=\'q"z\'><!-- c --><![CDATA[<<>>]]>t &lt;<x/><y>&apos;</y>u<?pi d?></r>';
    for (const indent of [0, 1, 2, 8]) {
      const ordered = readXmlOrdered(xml);
      if ('error' in ordered) throw new Error('must be valid');
      expect(estimateXmlLength(ordered.nodes, indent, false)).toBeGreaterThanOrEqual(
        conv('xml', 'xml', xml, indent).length,
      );
    }
    const tricky = new Map([
      [
        'r',
        new Map([
          ['@_k', '<>&"\''],
          ['#text', '<>&"\''],
          ['c', ['<', null, ''] as unknown],
        ]),
      ],
    ]);
    for (const indent of [0, 2, 8]) {
      expect(estimateWrittenLength(tricky, 'xml', indent)).toBeGreaterThanOrEqual(stringifyXml(tricky, indent).length);
    }
  });
});
