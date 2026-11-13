import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { jwtSpec } from '@tooly/tools/specs/jwt';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import JwtUI from './UI.svelte';
import { timeClaims } from './claims.ts';

/*
 * jsdom quirk: its TextEncoder returns a Uint8Array of Node's realm, so core's `instanceof Uint8Array` check on HMAC
 * secrets fails under jsdom only (real browsers have one realm). Re-wrap in the test realm's Uint8Array.
 */
const encode = TextEncoder.prototype.encode.bind(new TextEncoder());
TextEncoder.prototype.encode = (input?: string) => new Uint8Array(encode(input));

const EXAMPLE = (jwtSpec.modes[0]?.example as { token: string }).token;
const b64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_');
const SECRET_TOKEN = `${b64url({ alg: 'HS256' })}.${b64url({ claim: 'TOKEN-PAYLOAD-SECRET' })}.c2ln`;
const TIMED = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: 'a', exp: 1700000000, iat: 1699990000 })}.c2ln`;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/jwt');
});

describe('timeClaims', () => {
  it('annotates exp, nbf and iat with a UTC date', () => {
    expect(timeClaims({ exp: 1700000000, nbf: 'x', iat: 0, sub: 1 })).toEqual([
      { claim: 'exp', date: '2023-11-14 22:13:20' },
      { claim: 'iat', date: '1970-01-01 00:00:00' },
    ]);
  });
});

describe('JWT UI', () => {
  it('decodes a token into labelled, coloured header, payload and signature blocks', async () => {
    render(JwtUI, { props: uiProps('jwt'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Token'), { target: { value: TIMED } });
    const header = await screen.findByRole('region', { name: 'Header' });
    expect(header.textContent).toContain('"alg": "HS256"');
    expect(header.className).toMatch(/border-/);
    const payload = screen.getByRole('region', { name: 'Payload' });
    expect(payload.textContent).toContain('exp: 2023-11-14 22:13:20 UTC');
    expect(screen.getByRole('region', { name: 'Signature' }).textContent).toContain('c2ln');
  });

  it('shows the error for a malformed token', async () => {
    render(JwtUI, { props: uiProps('jwt'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Token'), { target: { value: 'not-a-jwt' } });
    expect(await screen.findByText(/exactly three dot-separated parts/)).toBeTruthy();
  });

  it('verifies with a key and reports validity', async () => {
    render(JwtUI, { props: uiProps('jwt', 'mode=verify'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Token'), { target: { value: EXAMPLE } });
    await fireEvent.input(screen.getByLabelText('Key or secret'), { target: { value: 'example-secret-do-not-use' } });
    expect(await screen.findByText('Signature valid')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Key or secret'), { target: { value: 'wrong-secret' } });
    expect(await screen.findByText('Signature invalid')).toBeTruthy();
  });

  it('signs a payload, and reports invalid payload JSON next to the field', async () => {
    render(JwtUI, { props: uiProps('jwt', 'mode=sign'), context: toolContextEntries() });
    const payload = screen.getByLabelText('Payload (JSON object)');
    await fireEvent.input(payload, { target: { value: '{"sub":' } });
    await fireEvent.input(screen.getByLabelText('Key or secret'), { target: { value: 'k' } });
    await waitFor(() => {
      expect(payload.getAttribute('aria-invalid')).toBe('true');
    });
    await fireEvent.input(payload, { target: { value: '{"sub":"x"}' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Signed token').value.split('.')).toHaveLength(3);
    });
  });

  it('keeps tokens, keys and payloads out of the URL, storage, attributes and the API example (Review Focus 4)', async () => {
    const { container } = render(JwtUI, {
      props: uiProps('jwt'),
      context: toolContextEntries({ apiEnabled: true }),
    });
    await fireEvent.input(screen.getByLabelText('Token'), { target: { value: SECRET_TOKEN } });
    await fireEvent.click(screen.getByRole('tab', { name: 'Verify' }));
    await fireEvent.input(screen.getByLabelText('Key or secret'), { target: { value: 'TOPSECRET-VERIFY-KEY' } });
    await screen.findByText(/Signature (in)?valid/);
    await fireEvent.click(screen.getByRole('tab', { name: 'Sign' }));
    await fireEvent.input(screen.getByLabelText('Payload (JSON object)'), {
      target: { value: '{"secretClaim":"PAYLOAD-SECRET"}' },
    });
    await fireEvent.input(screen.getByLabelText('Key or secret'), { target: { value: 'TOPSECRET-SIGN-KEY' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Signed token').value).not.toBe('');
    });
    const signed = screen.getByLabelText<HTMLTextAreaElement>('Signed token').value;
    await fireEvent.click(screen.getByRole('tab', { name: 'Decode' }));
    await new Promise((resolve) => setTimeout(resolve, 400));

    const secrets = ['TOPSECRET-VERIFY-KEY', 'TOPSECRET-SIGN-KEY', 'PAYLOAD-SECRET', SECRET_TOKEN, signed];
    const stored = Object.keys(localStorage)
      .map((key) => `${key}=${localStorage.getItem(key) ?? ''}`)
      .join('\n');
    const attributes = [...container.querySelectorAll('*')]
      .flatMap((element) => [...element.attributes].map((a) => a.value))
      .join('\n');
    const apiTexts = [...container.querySelectorAll('details')].map((d) => d.textContent).join('\n');
    expect(apiTexts).toContain('/api/v1/jwt/');
    for (const secret of secrets) {
      expect(location.href).not.toContain(secret);
      expect(stored).not.toContain(secret);
      expect(attributes).not.toContain(secret);
      expect(document.title).not.toContain(secret);
      expect(apiTexts).not.toContain(secret);
    }
  });
});
