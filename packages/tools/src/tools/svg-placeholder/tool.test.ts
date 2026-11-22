import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { svgPlaceholderTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('svg-placeholder manifest', () => {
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

const [mode] = tool.modes;
if (!mode) throw new Error('the tool has no mode');
const base = { width: 600, height: 400, text: '', fontSize: 40, background: '#cccccc', color: '#333333' };

describe('svg-placeholder generate', () => {
  it('runs through the core and shows the svg as an image', async () => {
    const output = (await mode.run(v.parse(mode.input, base), createFixedDeps())) as { svg: string };
    expect(output.svg).toContain('>600x400</text>');
    expect(mode.ui?.imageField).toBe('svg');
  });

  it('applies the defaults', () => {
    expect(v.parse(mode.input, {})).toEqual(base);
  });

  it.each(['red', '#ccc', '#cccccc" onload="alert(1)'])('refuses the background %j and names the field', (bad) => {
    const result = v.safeParse(mode.input, { ...base, background: bad });
    expect(result.success).toBe(false);
    expect(result.issues?.[0]?.path?.[0]?.key).toBe('background');
  });

  it('refuses a bad text colour and out-of-range numbers', () => {
    for (const bad of [{ color: 'red' }, { width: 0 }, { width: 10_001 }, { height: 1.5 }, { fontSize: 1_001 }]) {
      expect(v.safeParse(mode.input, { ...base, ...bad }).success).toBe(false);
    }
    expect(v.safeParse(mode.input, { ...base, text: 'x'.repeat(101) }).success).toBe(false);
  });
});
