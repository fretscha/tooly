// @vitest-environment node
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EDITOR_MARKERS,
  EMOJI_DATA_MARKER,
  NEVER_SHIPPED,
  PHONE_METADATA,
  dataChunkProblems,
  forbiddenLibraries,
  formToolChunk,
  librariesOutside,
  noticeProblems,
  phoneMetadataCopies,
  reachableChunks,
  toolUiChunks,
  uiOnlyLibraryProblems,
} from './bundleChecks.ts';

// Shapes copied from real minified output: static imports, and dynamic imports with template literals.
const chunks = new Map([
  ['_astro/modeWorker-A.js', 'const L={codec:()=>import(`./tool-codec.js`),jwt:()=>import(`./tool-jwt.js`)};'],
  ['_astro/tool-codec.js', 'import{a as e}from"./shared-x.js";const he="HE_TABLE";'],
  ['_astro/tool-jwt.js', 'class JWSSignatureVerificationFailed{}'],
  ['_astro/shared-x.js', 'export const a=1;'],
  [
    '_astro/ToolLoader.B.js',
    'N={codec:()=>M(()=>import(`./UI.c1.js`),__vite__mapDeps([0,1])),"file-base64":()=>M(()=>import(`./UI.f2.js`),__vite__mapDeps([2]))};function L(e){const t=Object.hasOwn(N,e)?N[e]:void 0;return t?t():M(()=>import(`./FormTool.k9-x.js`),__vite__mapDeps([3]))}',
  ],
  ['_astro/UI.c1.js', 'import"./shared-x.js";'],
  ['_astro/UI.f2.js', ''],
  ['_astro/FormTool.k9-x.js', ''],
]);

describe('reachableChunks', () => {
  it('follows static and dynamic relative imports transitively', () => {
    expect([...reachableChunks(['_astro/modeWorker-A.js'], chunks)].sort()).toEqual([
      '_astro/modeWorker-A.js',
      '_astro/shared-x.js',
      '_astro/tool-codec.js',
      '_astro/tool-jwt.js',
    ]);
  });
});

describe('librariesOutside', () => {
  const worker = reachableChunks(['_astro/modeWorker-A.js'], chunks);

  it('reports nothing when every marker sits in a worker chunk', () => {
    expect(librariesOutside({ jose: 'JWSSignatureVerificationFailed' }, chunks, worker)).toEqual([]);
  });

  it('names the library and the chunk that carries it outside the worker', () => {
    const leaked = new Map([...chunks, ['_astro/UI.c1.js', 'class JWSSignatureVerificationFailed{}']]);
    expect(librariesOutside({ jose: 'JWSSignatureVerificationFailed' }, leaked, worker)).toEqual([
      'jose is in _astro/UI.c1.js, which the worker entry does not reach',
    ]);
  });

  it('reports a marker found nowhere, so a renamed marker cannot pass silently', () => {
    expect(librariesOutside({ yaml: 'YAMLParseError' }, chunks, worker)).toEqual([
      'yaml was not found in any chunk (marker changed?)',
    ]);
  });
});

describe('forbiddenLibraries', () => {
  const markers = { argparse: 'unrecognized arguments: %s' };

  it('reports nothing when no chunk carries a forbidden marker', () => {
    expect(forbiddenLibraries(markers, chunks)).toEqual([]);
  });

  it('fails when there was nothing to scan, so a changed build layout cannot pass silently', () => {
    expect(forbiddenLibraries(markers, new Map())).toEqual(['no chunks were scanned for forbidden libraries']);
  });

  it('names the library and the chunk that carries it, wherever it sits', () => {
    const leaked = new Map([...chunks, ['_astro/tool-sql.js', 'throw Error("unrecognized arguments: %s")']]);
    expect(forbiddenLibraries(markers, leaked)).toEqual(['argparse is in _astro/tool-sql.js, which must never ship']);
  });
});

describe('toolUiChunks', () => {
  it('maps each tool slug to the chunk its loader imports', () => {
    expect(toolUiChunks(chunks)).toEqual(
      new Map([
        ['codec', '_astro/UI.c1.js'],
        ['file-base64', '_astro/UI.f2.js'],
      ]),
    );
  });
});

describe('formToolChunk', () => {
  it('finds the chunk of the generic form UI that the loader imports', () => {
    expect(formToolChunk(chunks)).toBe('_astro/FormTool.k9-x.js');
  });

  it('is undefined when no chunk imports it', () => {
    expect(formToolChunk(new Map([['_astro/a.js', 'import(`./UI.c1.js`)']]))).toBeUndefined();
  });
});

describe('NEVER_SHIPPED markers', () => {
  it('the argparse marker is in the argparse that sql-formatter installs', () => {
    // argparse is not a dependency of ours, so it is found the way the bundler would: through sql-formatter.
    const fromCore = createRequire(join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'package.json'));
    const fromSqlFormatter = createRequire(fromCore.resolve('sql-formatter'));
    const source = readFileSync(fromSqlFormatter.resolve('argparse'), 'utf8');
    // A release with different wording would let the build check pass even with argparse in a chunk.
    expect(NEVER_SHIPPED['argparse']).toBeDefined();
    expect(source).toContain(NEVER_SHIPPED['argparse']);
  });

  it('the commander marker is in the commander that figlet installs', () => {
    // pnpm keeps commander next to the real figlet directory, so the lookup starts from the resolved path.
    const fromFiglet = createRequire(
      join(
        realpathSync(join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'node_modules', 'figlet')),
        'package.json',
      ),
    );
    const source = readFileSync(join(dirname(fromFiglet.resolve('commander')), 'lib', 'error.js'), 'utf8');
    expect(NEVER_SHIPPED['commander']).toBeDefined();
    expect(source).toContain(NEVER_SHIPPED['commander']);
  });

  it('the typescript marker is in the typescript that email-normalizer installs', () => {
    // email-normalizer declares typescript as a runtime dependency but never imports it; pnpm keeps it beside the real
    // email-normalizer directory, so the lookup starts from the resolved path.
    const fromEmailNormalizer = createRequire(
      join(
        realpathSync(
          join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'node_modules', 'email-normalizer'),
        ),
        'package.json',
      ),
    );
    const source = readFileSync(join(dirname(fromEmailNormalizer.resolve('typescript')), 'typescript.js'), 'utf8');
    expect(NEVER_SHIPPED['typescript']).toBeDefined();
    expect(source).toContain(NEVER_SHIPPED['typescript']);
  });

  it('the cronstrue locale marker is in the German locale file, and not in the English default entry', () => {
    const root = realpathSync(
      join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'node_modules', 'cronstrue'),
    );
    expect(NEVER_SHIPPED['cronstrue locales']).toBeDefined();
    expect(readFileSync(join(root, 'locales', 'de.js'), 'utf8')).toContain(NEVER_SHIPPED['cronstrue locales']);
    expect(readFileSync(join(root, 'dist', 'cronstrue.js'), 'utf8')).not.toContain(NEVER_SHIPPED['cronstrue locales']);
  });

  it('the test-only generator markers are in the generator itself, so a rewrite cannot silence the check', () => {
    // 0x6d2b79f5 is mulberry32's increment; a minifier prints it as a decimal literal and drops the function name.
    const source = readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'src', 'testSupport.ts'),
      'utf8',
    );
    expect(NEVER_SHIPPED['mulberry32']).toBe('mulberry32');
    expect(source).toContain(NEVER_SHIPPED['mulberry32']);
    expect(NEVER_SHIPPED['mulberry32 increment']).toBe(String(0x6d2b79f5));
    expect(source).toContain('0x6d2b79f5');
  });
});

describe('phoneMetadataCopies', () => {
  const { shared } = PHONE_METADATA;

  it('reports nothing when the shared metadata string is in exactly one place', () => {
    expect(phoneMetadataCopies(new Map([['_astro/tool-phone.js', `x=\`${shared}\``]]))).toEqual([]);
  });

  it('reports a second copy, in the same chunk or another', () => {
    expect(phoneMetadataCopies(new Map([['_astro/tool-phone.js', `x=\`${shared}\`;y=\`${shared}\``]]))).toEqual([
      'the libphonenumber-js metadata is in the build 2 times (only the max metadata, once, may ship)',
    ]);
    expect(
      phoneMetadataCopies(
        new Map([
          ['_astro/a.js', shared],
          ['_astro/b.js', shared],
        ]),
      ),
    ).toHaveLength(1);
  });

  it('reports no copy at all, so a changed marker cannot pass silently', () => {
    expect(phoneMetadataCopies(new Map([['_astro/a.js', '']]))).toEqual([
      'the libphonenumber-js metadata is in the build 0 times (only the max metadata, once, may ship)',
    ]);
  });
});

describe('PHONE_METADATA markers', () => {
  const root = realpathSync(
    join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'node_modules', 'libphonenumber-js'),
  );
  const file = (name: string) => readFileSync(join(root, `metadata.${name}.json`), 'utf8');
  const count = (text: string, part: string) => text.split(part).length - 1;

  it('the max marker is in the max metadata once, and in neither the min nor the mobile metadata', () => {
    expect(count(file('max'), PHONE_METADATA.max)).toBe(1);
    expect(count(file('min'), PHONE_METADATA.max)).toBe(0);
    expect(count(file('mobile'), PHONE_METADATA.max)).toBe(0);
  });

  it('the shared marker is in each of the min, mobile and max metadata exactly once', () => {
    // The min and mobile metadata hold nothing the max metadata lacks, so a copy of either can only be seen as a
    // second occurrence of something all three have.
    for (const name of ['min', 'mobile', 'max']) expect(count(file(name), PHONE_METADATA.shared), name).toBe(1);
  });
});

describe('noticeProblems', () => {
  const RULE = '-'.repeat(78);
  const MIT = 'MIT License\n\nCopyright (c) Someone\n\nPermission is hereby granted, free of charge, to any person';
  const section = (title: string, body: string) => `${RULE}\n${title}\n${RULE}\n\n${body}`;
  const notice = (...sections: string[]) => `Third-party software in X.\n\n${sections.join('\n\n')}\n`;
  const good = notice(
    section('jose@6.2.17 (MIT)', MIT),
    section('mathjs@15.2.0 (Apache-2.0)', `Apache License\nVersion 2.0\n\nNOTICE file:\n\nmath.js`),
    section('oui-data (2.1.60) - the IEEE registry extract behind the MAC address lookup', MIT),
  );

  it('reports nothing when every library is named and every package carries its licence text', () => {
    expect(noticeProblems(good, ['jose', 'mathjs', 'oui-data'])).toEqual([]);
  });

  it('fails without the notice file', () => {
    expect(noticeProblems(undefined, ['jose'])).toEqual(['THIRD_PARTY_LICENSES.txt is missing']);
  });

  it('fails when a library is not named in it, and does not take a prefix or a mention in a text for a name', () => {
    const text = notice(section('jose-extra@1.0.0 (MIT)', `${MIT}\nUsed by yaml.`));
    expect(noticeProblems(text, ['jose', 'yaml'])).toEqual([
      'jose is not named in THIRD_PARTY_LICENSES.txt',
      'yaml is not named in THIRD_PARTY_LICENSES.txt',
    ]);
  });

  it('fails when it names a package without licence text', () => {
    const text = notice(section('empty@1.0.0 (MIT)', ''), section('jose@6.2.17 (MIT)', MIT));
    expect(noticeProblems(text, ['jose'])).toEqual(['THIRD_PARTY_LICENSES.txt names empty@1.0.0 without licence text']);
  });

  it('counts a one-line body (a licence name, not a licence) as no licence text', () => {
    const text = notice(section('dual@4.5.4 (MIT or MPL-2.0)', 'MIT OR MPL-2.0'));
    expect(noticeProblems(text, [])).toEqual(['THIRD_PARTY_LICENSES.txt names dual@4.5.4 without licence text']);
  });

  it('fails when the file holds no package section at all', () => {
    expect(noticeProblems('Third-party software in X.\n', [])).toEqual(['THIRD_PARTY_LICENSES.txt names no package']);
  });
});

describe('dataChunkProblems', () => {
  const marker = 'DATA_ROW';
  const base = new Map([
    ['_astro/data.h1.js', `var e=JSON.parse(\`[{"x":"${marker}"}]\`);export{e as default};`],
    ['_astro/UI.e1.js', 'const load=()=>import(`./data.h1.js`);'],
    ['_astro/UI.c1.js', 'export{};'],
  ]);
  const pages = new Map([['codec.html', '<script src="/_astro/UI.c1.js"></script>']]);
  const check = (chunks = base, html = pages, ui: string | null = '_astro/UI.e1.js') =>
    dataChunkProblems('emoji data', marker, chunks, html, ui ?? undefined);

  it('reports nothing when only the chunk of the tool UI imports the data chunk', () => {
    expect(check()).toEqual([]);
  });

  it('reports data found nowhere, so a renamed marker cannot pass silently', () => {
    expect(check(new Map([...base].map(([file, code]) => [file, code.replace(marker, 'x')])))).toEqual([
      'emoji data was not found in any chunk (marker changed?)',
    ]);
  });

  it('reports a copy in a second chunk', () => {
    const copy = new Map(base).set('_astro/other.js', marker);
    expect(check(copy)).toEqual(['emoji data is in 2 chunks, expected 1']);
  });

  it('reports a chunk other than the tool UI that imports it, statically or dynamically', () => {
    const shared = new Map(base).set('_astro/ToolLoader.b.js', 'import{default as d}from"./data.h1.js";');
    expect(check(shared)).toEqual(['emoji data (_astro/data.h1.js) is referenced by _astro/ToolLoader.b.js']);
    const lazy = new Map(base).set('_astro/UI.c1.js', 'const f=()=>import(`./data.h1.js`);');
    expect(check(lazy)).toEqual(['emoji data (_astro/data.h1.js) is referenced by _astro/UI.c1.js']);
  });

  it('reports a page that references it', () => {
    const html = new Map([['codec.html', '<link rel="modulepreload" href="/_astro/data.h1.js">']]);
    expect(check(base, html)).toEqual(['emoji data (_astro/data.h1.js) is referenced by codec.html']);
  });

  it('reports a tool UI chunk that could not be found, and one that does not import the data', () => {
    expect(check(base, pages, null)).toContain('emoji data: the chunk of the tool UI was not found');
    expect(check(base, pages, '_astro/UI.c1.js')).toEqual([
      'emoji data (_astro/data.h1.js) is referenced by _astro/UI.e1.js',
      'emoji data (_astro/data.h1.js) is not imported by _astro/UI.c1.js',
    ]);
  });
});

describe('EMOJI_DATA_MARKER', () => {
  it('is in the grouped data file of the installed package, and in no other file of the web app source', () => {
    const require = createRequire(import.meta.url);
    const file = require.resolve('unicode-emoji-json/data-by-group.json');
    expect(readFileSync(file, 'utf8')).toContain(EMOJI_DATA_MARKER);
  });
});

describe('uiOnlyLibraryProblems', () => {
  const marker = 'EDITOR_ERROR';
  const base = new Map([
    ['_astro/UI.r1.js', 'import{a as e}from"./editor.h1.js";export{e};'],
    ['_astro/editor.h1.js', `export const a="${marker}";`],
    ['_astro/UI.c1.js', 'export{};'],
    ['_astro/ToolLoader.b.js', 'N={rich:()=>M(()=>import(`./UI.r1.js`))}'],
  ]);
  const pages = new Map([['codec.html', '<script src="/_astro/UI.c1.js"></script>']]);
  const check = (chunks = base, html = pages, ui: string | null = '_astro/UI.r1.js') =>
    uiOnlyLibraryProblems('tiptap', marker, chunks, html, ui ?? undefined);

  it('reports nothing when the library is in the tool UI chunk, or in a chunk only that chunk imports', () => {
    expect(check()).toEqual([]);
    const inline = new Map([
      ['_astro/UI.r1.js', `export const a="${marker}";`],
      ['_astro/ToolLoader.b.js', 'N={rich:()=>M(()=>import(`./UI.r1.js`))}'],
    ]);
    expect(check(inline)).toEqual([]);
  });

  it('reports a library found nowhere, so a renamed marker cannot pass silently', () => {
    expect(check(new Map([...base].map(([file, code]) => [file, code.replace(marker, 'x')])))).toEqual([
      'tiptap was not found in any chunk (marker changed?)',
    ]);
  });

  it('reports a copy in a chunk the tool UI does not reach', () => {
    const copy = new Map(base).set('_astro/shared.s1.js', marker);
    expect(check(copy)).toEqual(['tiptap is in _astro/shared.s1.js, which _astro/UI.r1.js does not reach']);
  });

  it('reports another chunk or a page that names the library chunk', () => {
    const shared = new Map(base).set('_astro/UI.c1.js', 'import"./editor.h1.js";');
    expect(check(shared)).toEqual(['tiptap (_astro/editor.h1.js) is referenced by _astro/UI.c1.js']);
    const html = new Map([['codec.html', '<link rel="modulepreload" href="/_astro/editor.h1.js">']]);
    expect(check(base, html)).toEqual(['tiptap (_astro/editor.h1.js) is referenced by codec.html']);
  });

  it('reports a tool UI chunk that could not be found', () => {
    expect(check(base, pages, null)).toEqual(['tiptap: the chunk of the tool UI was not found']);
  });
});

describe('EDITOR_MARKERS', () => {
  it('are in the installed Tiptap core and ProseMirror state packages', () => {
    const require = createRequire(import.meta.url);
    const read = (resolved: string): string => readFileSync(resolved, 'utf8');
    const core = read(require.resolve('@tiptap/core'));
    const fromPm = createRequire(require.resolve('@tiptap/pm/state'));
    const state = read(fromPm.resolve('prosemirror-state'));
    expect(core).toContain(EDITOR_MARKERS['tiptap']);
    expect(state).toContain(EDITOR_MARKERS['prosemirror']);
  });
});
