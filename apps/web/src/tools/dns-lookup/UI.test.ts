import { readdirSync, readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import DnsUI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/dns-lookup');
});
afterEach(() => {
  vi.restoreAllMocks();
});

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const problem = (status: number, type: string, headers: Record<string, string> = {}, extra = {}) =>
  new Response(JSON.stringify({ type: `urn:tooly:problem:${type}`, title: 't', status, detail: 'd', ...extra }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });

const ctx = () => toolContextEntries({ serverTools: true });

describe('DNS lookup UI', () => {
  it('looks up on submit only, with exactly one same-origin POST, and shows a results table', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({
        name: 'example.com',
        results: [
          { type: 'A', records: ['93.184.215.14'] },
          { type: 'AAAA', records: [], error: 'not-found' },
        ],
      }),
    );
    render(DnsUI, { props: uiProps('dns-lookup'), context: ctx() });
    await fireEvent.input(screen.getByLabelText('Host name'), { target: { value: 'example.com' } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetchSpy).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    const table = await screen.findByRole('table', { name: 'Results for example.com' });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/internal/tools/dns-lookup/lookup');
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe('{"name":"example.com","types":["A","AAAA"]}');
    expect(within(table).getByText('93.184.215.14')).toBeTruthy();
    expect(within(table).getByText('No records')).toBeTruthy();
    expect(location.search).toBe('?name=example.com');
  });

  it('applies name and types from the URL', () => {
    render(DnsUI, { props: uiProps('dns-lookup', 'name=example.org&types=MX,TXT,BOGUS'), context: ctx() });
    expect(screen.getByLabelText<HTMLInputElement>('Host name').value).toBe('example.org');
    expect(screen.getByLabelText<HTMLInputElement>('MX').checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('A').checked).toBe(false);
  });

  it.each([
    [problem(429, 'rate-limited', { 'retry-after': '5' }), 'Too many requests. Try again in 5 seconds.'],
    [problem(404, 'disabled'), 'This tool is disabled on this server.'],
    [problem(503, 'busy'), 'The server is busy. Try again shortly.'],
    [problem(503, 'timeout'), 'This took too long and was stopped. Try a smaller input.'],
  ])('shows a clear message for server answers (%#)', async (response, text) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    render(DnsUI, { props: uiProps('dns-lookup', 'name=example.com'), context: ctx() });
    await fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText(text, { selector: '.alert *' })).toBeTruthy();
  });

  it('shows a validation error next to the name field', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      problem(400, 'validation', {}, { errors: [{ field: 'name', message: 'Invalid length' }] }),
    );
    render(DnsUI, { props: uiProps('dns-lookup', 'name=x'), context: ctx() });
    await fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => {
      expect(document.getElementById('dns-name-error')?.textContent).toBe('Invalid value. Invalid length');
    });
  });

  it('does not import any manifest or core module (they would bundle the Unicode tables)', () => {
    for (const file of readdirSync(import.meta.dirname).filter((f) => !f.endsWith('.test.ts'))) {
      expect(readFileSync(`${import.meta.dirname}/${file}`, 'utf8')).not.toMatch(/@tooly\/(tools|core)/);
    }
  });
});
