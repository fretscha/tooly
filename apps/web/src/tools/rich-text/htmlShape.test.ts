import { describe, expect, it } from 'vitest';
import { countTags, htmlShape, shapeOf } from './htmlShape.ts';

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

describe('shapeOf', () => {
  it('counts the elements and the deepest nesting of a tree', () => {
    const doc = parse('<div><p>a <b>b</b></p><p>c</p></div>');
    // head, body, div, p, b, p: the root itself is not counted
    expect(shapeOf(doc.documentElement)).toEqual({ elements: 6, depth: 4 });
  });

  it('counts an empty document and a bare element', () => {
    expect(shapeOf(parse('').documentElement)).toEqual({ elements: 2, depth: 1 });
    const element = document.createElement('div');
    expect(shapeOf(element)).toEqual({ elements: 0, depth: 0 });
  });

  it('does not count text or comments', () => {
    const root = document.createElement('div');
    root.append('text', document.createComment('c'), document.createElement('i'));
    expect(shapeOf(root)).toEqual({ elements: 1, depth: 1 });
  });

  it('walks a chain of 100,000 elements built without recursion, and a wide tree', () => {
    // Plain objects with the three links the walk reads: a real DOM implementation takes quadratic time to build a
    // tree this deep, and the walk only needs the links.
    interface Link {
      nodeType: number;
      firstChild: Link | null;
      nextSibling: Link | null;
      parentNode: Link | null;
    }
    const holder: Link = { nodeType: 1, firstChild: null, nextSibling: null, parentNode: null };
    let parent = holder;
    for (let i = 0; i < 100_000; i += 1) {
      const child: Link = { nodeType: 1, firstChild: null, nextSibling: null, parentNode: parent };
      parent.firstChild = child;
      parent = child;
    }
    expect(shapeOf(holder as unknown as Node)).toEqual({ elements: 100_000, depth: 100_000 });
    const wide = document.createElement('div');
    for (let i = 0; i < 50_000; i += 1) wide.append(document.createElement('p'));
    expect(shapeOf(wide)).toEqual({ elements: 50_000, depth: 1 });
  });

  it('returns to the right depth after a deep branch', () => {
    const root = document.createElement('div');
    const a = root.appendChild(document.createElement('a'));
    a.append(document.createElement('b'));
    root.append(document.createElement('i'));
    expect(shapeOf(root)).toEqual({ elements: 3, depth: 2 });
  });
});

describe('htmlShape', () => {
  it('measures the tree the browser makes of a string, not the string', () => {
    // An unmatched end tag does not close anything; a slash on a div does not close it either.
    expect(htmlShape('<div></x>'.repeat(50)).depth).toBeGreaterThan(40);
    expect(htmlShape('<div/>'.repeat(50)).depth).toBeGreaterThan(40);
    expect(htmlShape('<!--><div>'.repeat(50)).depth).toBeGreaterThan(40);
  });

  it('is not run by what it parses: a script stays inert', () => {
    delete (window as unknown as { __ran?: number }).__ran;
    htmlShape('<script>window.__ran=1</script><img src=x onerror="window.__ran=1">');
    expect((window as unknown as { __ran?: number }).__ran).toBeUndefined();
  });
});

describe('countTags', () => {
  it('counts start and end tags, however the browser would read them', () => {
    expect(countTags('')).toBe(0);
    expect(countTags('plain text')).toBe(0);
    expect(countTags('<p>a <b>b</b></p>')).toBe(4);
    expect(countTags('<div/><div></x><!--><rt>')).toBe(4);
  });

  it('does not count text that only looks like a tag', () => {
    expect(countTags('1 < 2 and 3 <4 and a <= b and < p>')).toBe(0);
    expect(countTags('<')).toBe(0);
    expect(countTags('</')).toBe(0);
  });

  it('is linear on a megabyte', () => {
    expect(countTags('<a>'.repeat(333_333))).toBe(333_333);
  });
});
