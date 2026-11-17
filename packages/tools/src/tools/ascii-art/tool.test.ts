import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { ASCII_FONTS } from '@tooly/core';
import { ASCII_FONT_IDS } from './schema.ts';
import { asciiArtTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('ascii-art manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });
});

describe('ascii-art draw mode', () => {
  const draw = tool.modes.find((mode) => mode.id === 'draw');
  if (!draw) throw new Error('the ascii-art tool has no draw mode');

  it('keeps the schema font list equal to the core list', () => {
    expect([...ASCII_FONT_IDS]).toEqual([...ASCII_FONTS]);
  });

  it('asks for an output pane that does not wrap', () => {
    expect(draw.ui?.outputWrap).toBe(false);
  });

  it('draws, and keeps the font and width in the URL and storage but not the text', () => {
    expect(draw.urlFields).toEqual(['font', 'width']);
    expect(draw.persistFields).toEqual(['font', 'width']);
    expect(v.parse(draw.input, { text: 'a' })).toEqual({ text: 'a', font: 'standard', width: 80 });
  });

  it('bounds the text, the width and the font', () => {
    expect(v.safeParse(draw.input, { text: 'a'.repeat(500) }).success).toBe(true);
    expect(v.safeParse(draw.input, { text: 'a'.repeat(501) }).success).toBe(false);
    for (const width of [19, 201, 20.5]) expect(v.safeParse(draw.input, { text: 'a', width }).success).toBe(false);
    expect(v.safeParse(draw.input, { text: 'a', font: 'nope' }).success).toBe(false);
  });

  it('reports characters it cannot draw as a field error', async () => {
    await expect(draw.run({ text: 'é', font: 'standard', width: 80 }, createFixedDeps())).rejects.toMatchObject({
      code: 'unsupported-characters',
      field: 'text',
    });
  });
});
