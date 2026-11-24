import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import { noteBlocks, toolNote } from './toolNote.ts';

describe('noteBlocks', () => {
  it('splits paragraphs at blank lines and keeps line breaks inside one as spaces', () => {
    expect(noteBlocks('One line\ngoes on.\n\nTwo.')).toEqual([
      { kind: 'paragraph', text: 'One line goes on.' },
      { kind: 'paragraph', text: 'Two.' },
    ]);
  });

  it('makes a block whose every line starts with "- " a list, and a heading line before it its title', () => {
    expect(noteBlocks('Not checked:\n- trust\n- revocation\n\n- a\n- b')).toEqual([
      { kind: 'list', title: 'Not checked:', items: ['trust', 'revocation'] },
      { kind: 'list', title: '', items: ['a', 'b'] },
    ]);
  });

  it('treats a block with a list line in the middle of text as a paragraph', () => {
    expect(noteBlocks('Text\n- not a list\nmore')).toEqual([{ kind: 'paragraph', text: 'Text - not a list more' }]);
  });

  it('ignores surrounding whitespace and empty blocks', () => {
    expect(noteBlocks('\n\n  Only.  \n\n\n')).toEqual([{ kind: 'paragraph', text: 'Only.' }]);
    expect(noteBlocks('')).toEqual([]);
  });
});

describe('toolNote', () => {
  it('reads the note of a tool in the page locale', () => {
    const tool = registry.getTool('pdf-signature');
    if (!tool) throw new Error('pdf-signature is not registered');
    expect(toolNote(tool, 'en')).toContain('What "intact" means');
    expect(toolNote(tool, 'de')).toContain('Was „intakt“ bedeutet');
  });

  it('is undefined for a tool without a note', () => {
    const tool = registry.getTool('hash');
    if (!tool) throw new Error('hash is not registered');
    expect(toolNote(tool, 'en')).toBeUndefined();
  });
});
