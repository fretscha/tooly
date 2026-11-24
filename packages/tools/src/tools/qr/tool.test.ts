import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { toolJsonSchema } from '../../jsonSchema.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { qrTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('qr manifest', () => {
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

  it.each(cases)('%s shows its svg as an image', (_id, mode) => {
    expect(mode.ui?.imageField).toBe('svg');
  });
});

const text = tool.modes.find((mode) => mode.id === 'text');
const wifi = tool.modes.find((mode) => mode.id === 'wifi');
if (!text || !wifi) throw new Error('the tool lacks a mode');
const appearance = { ecc: 'M', foreground: '#000000', background: '#ffffff' };
const textInput = { text: 'hello', ...appearance };
const wifiInput = { ssid: 'Home', password: 'secret12', encryption: 'WPA', hidden: false, ...appearance };

describe('qr text', () => {
  it('applies the defaults and runs through the core', async () => {
    const parsed = v.parse(text.input, { text: 'hello' });
    expect(parsed).toEqual(textInput);
    const output = (await text.run(parsed, createFixedDeps())) as { svg: string };
    expect(output.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 290">')).toBe(true);
  });

  it('keeps the text out of the URL and of storage: only the three options may be declared', () => {
    expect(text.urlFields).toEqual(['ecc', 'foreground', 'background']);
    expect(text.persistFields).toEqual(['ecc', 'foreground', 'background']);
    expect(text.secret).toBeUndefined();
  });

  it('takes 1 to 2,953 characters', () => {
    expect(v.safeParse(text.input, { ...textInput, text: '' }).success).toBe(false);
    expect(v.safeParse(text.input, { ...textInput, text: 'a'.repeat(2_953) }).success).toBe(true);
    expect(v.safeParse(text.input, { ...textInput, text: 'a'.repeat(2_954) }).success).toBe(false);
  });

  it.each(['red', '#ccc', '#00000g', '#000000" onload="alert(1)', 'red" onload="alert(1)'])(
    'refuses the colour %j before the core runs, and names the field',
    (bad) => {
      for (const field of ['foreground', 'background']) {
        const result = v.safeParse(text.input, { ...textInput, [field]: bad });
        expect(result.success).toBe(false);
        expect(result.issues?.[0]?.path?.[0]?.key).toBe(field);
      }
    },
  );

  it('refuses an unknown error correction level', () => {
    expect(v.safeParse(text.input, { ...textInput, ecc: 'X' }).success).toBe(false);
  });

  it('reports text that does not fit the level as too-long on the text field', () => {
    const parsed = v.parse(text.input, { ...textInput, text: 'a'.repeat(2_000), ecc: 'H' });
    expect(() => text.run(parsed, createFixedDeps())).toThrow(
      expect.objectContaining({ code: 'too-long', field: 'text' }),
    );
  });
});

describe('qr wifi', () => {
  it('returns the payload with the code', async () => {
    const output = (await wifi.run(v.parse(wifi.input, wifiInput), createFixedDeps())) as {
      svg: string;
      payload: string;
    };
    expect(output.payload).toBe('WIFI:T:WPA;S:Home;P:secret12;;');
    expect(output.svg.startsWith('<svg ')).toBe(true);
  });

  it('writes a hex-looking SSID and password in quotes so that phones read them as text', async () => {
    const parsed = v.parse(wifi.input, { ...wifiInput, ssid: 'deadbeef', password: '12345678' });
    const output = (await wifi.run(parsed, createFixedDeps())) as { payload: string };
    expect(output.payload).toBe('WIFI:T:WPA;S:"deadbeef";P:"12345678";;');
  });

  it('is a secret mode that declares no urlFields and no persistFields', () => {
    expect(wifi.secret).toBe(true);
    expect(wifi.urlFields).toBeUndefined();
    expect(wifi.persistFields).toBeUndefined();
    expect(wifi.ui?.fields?.['password']).toEqual({ widget: 'secret' });
  });

  it('applies the defaults', () => {
    expect(v.parse(wifi.input, { ssid: 'Home' })).toEqual({ ...wifiInput, password: '' });
  });

  it('bounds the SSID to 1..32 characters and the password to 63', () => {
    expect(v.safeParse(wifi.input, { ...wifiInput, ssid: '' }).success).toBe(false);
    expect(v.safeParse(wifi.input, { ...wifiInput, ssid: 'a'.repeat(33) }).success).toBe(false);
    expect(v.safeParse(wifi.input, { ...wifiInput, password: 'a'.repeat(63) }).success).toBe(true);
    expect(v.safeParse(wifi.input, { ...wifiInput, password: 'a'.repeat(64) }).success).toBe(false);
  });

  it('publishes the password bound as 63 characters, and refuses a huge string with one message', () => {
    const schema = toolJsonSchema(wifi.input, 'input') as { properties: { password: { maxLength?: number } } };
    expect(schema.properties.password.maxLength).toBe(63);
    const huge = v.safeParse(wifi.input, { ...wifiInput, password: 'a'.repeat(1_000_000) });
    expect(huge.issues?.map((issue) => issue.message)).toEqual(['A Wi-Fi password has at most 63 characters.']);
  });

  it('counts the password in code points, as the minimum of 8 does, and says so', () => {
    expect(v.safeParse(wifi.input, { ...wifiInput, password: '😀'.repeat(63) }).success).toBe(true);
    const tooLong = v.safeParse(wifi.input, { ...wifiInput, password: '😀'.repeat(64) });
    expect(tooLong.success).toBe(false);
    expect(tooLong.issues?.[0]?.message).toContain('characters');
  });

  it('refuses a colour with markup in it, and an unknown encryption', () => {
    expect(v.safeParse(wifi.input, { ...wifiInput, foreground: 'red" onload="alert(1)' }).success).toBe(false);
    expect(v.safeParse(wifi.input, { ...wifiInput, encryption: 'WPA3' }).success).toBe(false);
  });

  it.each([
    [{ password: '' }, 'missing-password', 'password'],
    [{ ssid: 'ä'.repeat(17) }, 'ssid-too-long', 'ssid'],
  ])('reports %j as %s on the field %s', (change, code, field) => {
    const parsed = v.parse(wifi.input, { ...wifiInput, ...change });
    expect(() => wifi.run(parsed, createFixedDeps())).toThrow(expect.objectContaining({ code, field }));
  });

  it('encodes the largest accepted network at the highest error correction level', () => {
    // The payload stays far below the capacity of a code, so the too-long error cannot come from this mode.
    const parsed = v.parse(wifi.input, { ...wifiInput, ssid: '\\'.repeat(32), password: ';'.repeat(63), ecc: 'H' });
    expect(() => wifi.run(parsed, createFixedDeps())).not.toThrow();
  });
});
