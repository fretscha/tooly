import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { createFixedDeps } from '@tooly/tools/testing';
import * as v from 'valibot';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

const mode = registry.getTool('http-status')?.modes[0];
if (mode === undefined) throw new Error('the http-status tool has no mode');
const { entries: STATUS } = (await mode.run(v.parse(mode.input, {}), createFixedDeps())) as {
  entries: { code: number; description: string }[];
};

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/http-status');
});

describe('HTTP status UI', () => {
  it('lists every code by category, with its name and description', async () => {
    render(UI, { props: uiProps('http-status'), context: toolContextEntries() });
    expect(await screen.findByRole('heading', { name: '4xx Client error' })).toBeTruthy();
    for (const title of ['1xx Informational', '2xx Success', '3xx Redirection', '5xx Server error'])
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByText("418 I'm a teapot")).toBeTruthy();
    expect(
      screen.getByText('The server has nothing at this address, or does not want to say that it does.'),
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Copy / })).toHaveLength(STATUS.length);
  });

  it('shows German descriptions, with the names still in English', async () => {
    render(UI, { props: uiProps('http-status', '', 'de'), context: toolContextEntries({ locale: 'de' }) });
    expect(await screen.findByText('404 Not Found')).toBeTruthy();
    expect(
      screen.getByText('Der Server hat unter dieser Adresse nichts, oder er will nicht sagen, dass er etwas hat.'),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: '4xx Clientfehler' })).toBeTruthy();
  });

  it('narrows the list by the search box and keeps the search in the URL', async () => {
    render(UI, { props: uiProps('http-status'), context: toolContextEntries() });
    await screen.findByText('404 Not Found');
    await fireEvent.input(screen.getByLabelText('Filter'), { target: { value: 'TEAPOT' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText("418 I'm a teapot")).toBeTruthy();
    await waitFor(() => {
      expect(location.search).toBe('?query=TEAPOT');
    });
  });

  it('starts with the search from the URL', async () => {
    render(UI, { props: uiProps('http-status', 'query=gone'), context: toolContextEntries() });
    expect(await screen.findByText('410 Gone')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Filter').value).toBe('gone');
    expect(screen.queryByText('404 Not Found')).toBeNull();
  });
});

describe('HTTP status messages', () => {
  const catalogue = (locale: string) =>
    JSON.parse(readFileSync(`${import.meta.dirname}/../../../messages/${locale}.json`, 'utf8')) as Record<
      string,
      string
    >;

  it.each(['en', 'de'])('has a description for every code in %s.json', (locale) => {
    const messages = catalogue(locale);
    expect(
      STATUS.filter((entry) => !messages[`tool_http_status_sheet_${String(entry.code)}`]).map((e) => e.code),
    ).toEqual([]);
  });

  it('keeps the English message equal to the entry text, and the German one different', () => {
    const en = catalogue('en');
    const de = catalogue('de');
    for (const entry of STATUS) {
      const key = `tool_http_status_sheet_${String(entry.code)}`;
      expect(en[key], key).toBe(entry.description);
      expect(de[key], key).not.toBe(entry.description);
    }
  });
});
