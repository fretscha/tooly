import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { toolContextEntries } from '../lib/toolContext.ts';
import ReferenceSheet from './ReferenceSheet.svelte';
import type { ReferenceEntry, ReferenceMessage } from '../lib/referenceSheet.ts';

const entries: ReferenceEntry[] = [
  { id: 'b1', section: 'second', term: 'beta', meaning: 'English beta.' },
  { id: 'a1', section: 'first', term: 'alpha', meaning: 'English alpha.' },
  { id: 'a2', section: 'first', term: '<img src=x onerror=alert(1)>', meaning: 'English markup.' },
];
// Stand-ins for compiled messages: they answer in the language they are asked for.
const text =
  (en: string, de: string): ReferenceMessage =>
  (_inputs, options) =>
    options?.locale === 'de' ? de : en;
const sectionLabel = { first: text('First', 'Erste'), second: text('Second', 'Zweite') };
const meanings = { a1: text('Alpha meaning', 'Alpha Bedeutung') };
const props = { entries, meanings, sectionLabel, idPrefix: 'demo', loadingLabel: 'Loading the demo…' };

describe('ReferenceSheet', () => {
  it('lists the sections in the order given, not the order of the entries', () => {
    render(ReferenceSheet, { props, context: toolContextEntries() });
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'First',
      'Second',
    ]);
    const first = within(screen.getByRole('region', { name: 'First' }));
    expect(first.getAllByRole('listitem').map((item) => item.querySelector('code')?.textContent)).toEqual([
      'alpha',
      '<img src=x onerror=alert(1)>',
    ]);
  });

  it('shows the message of an entry, else its English text, and a copy button per term', () => {
    render(ReferenceSheet, { props, context: toolContextEntries() });
    expect(screen.getByText('Alpha meaning')).toBeTruthy();
    expect(screen.getByText('English beta.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy alpha' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Copy / })).toHaveLength(3);
  });

  it('renders a term that looks like HTML as text', () => {
    const { container } = render(ReferenceSheet, { props, context: toolContextEntries() });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>').tagName).toBe('CODE');
  });

  it('shows the German meaning and section title on the German page', () => {
    render(ReferenceSheet, { props, context: toolContextEntries({ locale: 'de' }) });
    expect(screen.getByRole('heading', { name: 'Erste' })).toBeTruthy();
    expect(screen.getByText('Alpha Bedeutung')).toBeTruthy();
    expect(screen.queryByText('Alpha meaning')).toBeNull();
  });

  it('says it is loading', () => {
    render(ReferenceSheet, { props: { ...props, entries: undefined }, context: toolContextEntries() });
    expect(screen.getByText('Loading the demo…')).toBeTruthy();
  });

  it('shows a failure instead of the loading text', () => {
    render(ReferenceSheet, {
      props: { ...props, entries: undefined, failed: 'It did not work.' },
      context: toolContextEntries(),
    });
    expect(screen.getByText('It did not work.')).toBeTruthy();
    expect(screen.queryByText('Loading the demo…')).toBeNull();
  });

  it('has no search box unless asked for', () => {
    render(ReferenceSheet, { props, context: toolContextEntries() });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('narrows the entries by what is typed, in the shown language, and says when nothing matches', async () => {
    render(ReferenceSheet, { props: { ...props, filter: true }, context: toolContextEntries({ locale: 'de' }) });
    const box = screen.getByLabelText('Filtern');
    await fireEvent.input(box, { target: { value: 'BEDEUT' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('alpha')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Zweite' })).toBeNull();
    await fireEvent.input(box, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByRole('status').textContent.trim()).toBe('Nichts passt zum Filter.');
    await fireEvent.input(box, { target: { value: '' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('status').textContent.trim()).toBe('');
  });

  it('also matches the term', async () => {
    render(ReferenceSheet, { props: { ...props, filter: true }, context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Filter'), { target: { value: 'BETA' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});
