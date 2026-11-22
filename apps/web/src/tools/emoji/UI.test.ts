import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import { loadEmoji } from './data.ts';
import type { Emoji } from './search.ts';
import UI from './UI.svelte';

const GROUPS = [
  'smileys_emotion',
  'people_body',
  'animals_nature',
  'food_drink',
  'travel_places',
  'activities',
  'objects',
  'symbols',
  'flags',
] as const;

const DATA: Emoji[] = [
  { emoji: '😀', name: 'grinning face', slug: 'grinning_face', group: 'smileys_emotion' },
  { emoji: '👍', name: 'thumbs up', slug: 'thumbs_up', group: 'people_body' },
  { emoji: '🐶', name: 'dog face', slug: 'dog_face', group: 'animals_nature' },
  { emoji: '🍎', name: 'red apple', slug: 'red_apple', group: 'food_drink' },
  { emoji: '🚀', name: 'rocket', slug: 'rocket', group: 'travel_places' },
  { emoji: '⚽', name: 'soccer ball', slug: 'soccer_ball', group: 'activities' },
  { emoji: '💡', name: 'light bulb', slug: 'light_bulb', group: 'objects' },
  { emoji: '❤️', name: 'red heart', slug: 'red_heart', group: 'symbols' },
  { emoji: '🇨🇭', name: 'flag: Switzerland', slug: 'flag_switzerland', group: 'flags' },
];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/emoji');
});

const mount = (writeText: (text: string) => Promise<void> = () => Promise.resolve(), locale: 'en' | 'de' = 'en') =>
  render(UI, {
    props: { ...uiProps('emoji', '', locale), load: () => Promise.resolve(DATA), writeText },
    context: toolContextEntries({ locale }),
  });
const search = () => screen.getByLabelText<HTMLInputElement>(/^Search/);
const status = () => screen.getByTestId('emoji-status');

describe('Emoji picker UI', () => {
  it('says that the data is loading, then shows it', async () => {
    let finish: (value: Emoji[]) => void = () => undefined;
    render(UI, {
      props: { ...uiProps('emoji'), load: () => new Promise<Emoji[]>((resolve) => (finish = resolve)) },
      context: toolContextEntries(),
    });
    expect(screen.getByText('Loading the emoji…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'rocket' })).toBeNull();
    finish(DATA);
    expect(await screen.findByRole('button', { name: 'rocket' })).toBeTruthy();
    expect(screen.queryByText('Loading the emoji…')).toBeNull();
  });

  it('says so when the data cannot be loaded, as an alert a screen reader announces', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      render(UI, {
        props: { ...uiProps('emoji'), load: () => Promise.reject(new Error('boom')) },
        context: toolContextEntries(),
      });
      expect((await screen.findByRole('alert')).textContent).toBe('The emoji could not be loaded.');
      expect(screen.queryByText('boom')).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it('shows the nine groups as headings, in the order of the data', async () => {
    mount();
    await screen.findByRole('button', { name: 'rocket' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Smileys & Emotion',
      'People & Body',
      'Animals & Nature',
      'Food & Drink',
      'Travel & Places',
      'Activities',
      'Objects',
      'Symbols',
      'Flags',
    ]);
  });

  it('shows the German group names and says in German that the emoji names are English', async () => {
    mount(undefined, 'de');
    await screen.findByRole('button', { name: 'rocket' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Smileys & Emotionen',
      'Menschen & Körper',
      'Tiere & Natur',
      'Essen & Trinken',
      'Reisen & Orte',
      'Aktivitäten',
      'Objekte',
      'Symbole',
      'Flaggen',
    ]);
    expect(screen.getByText('Die Namen der Emoji sind englisch.')).toBeTruthy();
  });

  it('filters while typing, drops the groups that become empty and says when nothing matches', async () => {
    mount();
    await screen.findByRole('button', { name: 'rocket' });
    await fireEvent.input(search(), { target: { value: 'face' } });
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'grinning face',
      'dog face',
    ]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Smileys & Emotion',
      'Animals & Nature',
    ]);
    await fireEvent.input(search(), { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.getByText('No emoji match.')).toBeTruthy();
    await fireEvent.input(search(), { target: { value: '' } });
    expect(screen.getAllByRole('button')).toHaveLength(DATA.length);
  });

  it('limits the search box to 100 characters', async () => {
    mount();
    await screen.findByRole('button', { name: 'rocket' });
    expect(search().maxLength).toBe(100);
  });

  it('makes each emoji a button named by its name, with the glyph hidden from assistive technology', async () => {
    mount();
    const button = await screen.findByRole('button', { name: 'thumbs up' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.textContent).toBe('👍');
    expect(button.querySelector('[aria-hidden="true"]')?.textContent).toBe('👍');
    expect(screen.getByRole('button', { name: 'flag: Switzerland' })).toBeTruthy();
  });

  it('copies the emoji on click and announces it in a polite live region', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    mount(writeText);
    await fireEvent.click(await screen.findByRole('button', { name: 'rocket' }));
    await waitFor(() => {
      expect(status().textContent).toContain('Copied');
    });
    expect(writeText).toHaveBeenCalledExactlyOnceWith('🚀');
    expect(status().textContent).toContain('rocket');
    expect(status().textContent).toContain('U+1F680');
    expect(status().getAttribute('role')).toBe('status');
    expect(status().getAttribute('aria-live')).toBe('polite');
  });

  it('announces a second copy of the same emoji again, by replacing the announcement node', async () => {
    mount();
    const button = await screen.findByRole('button', { name: 'rocket' });
    await fireEvent.click(button);
    await waitFor(() => {
      expect(status().textContent).toContain('Copied');
    });
    const first = status().firstElementChild;
    await fireEvent.click(button);
    await waitFor(() => {
      expect(status().firstElementChild).not.toBe(first);
    });
    expect(status().textContent).toContain('Copied');
  });

  it('shows the error text when the clipboard write fails, and no success message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mount(() => Promise.reject(new Error('denied')));
      await fireEvent.click(await screen.findByRole('button', { name: 'rocket' }));
      await waitFor(() => {
        expect(status().textContent).toContain('Copying failed.');
      });
      expect(status().textContent).not.toContain('Copied');
      expect(status().textContent).not.toContain('denied');
    } finally {
      warn.mockRestore();
    }
  });

  it('requests nothing from another origin and stores nothing', async () => {
    const request = vi.spyOn(globalThis, 'fetch');
    try {
      mount();
      await fireEvent.click(await screen.findByRole('button', { name: 'rocket' }));
      await fireEvent.input(search(), { target: { value: 'rocket' } });
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('shows the real data of the package in the nine groups', async () => {
    const real = await loadEmoji();
    expect(real).toHaveLength(1_914);
    expect([...new Set(real.map((entry) => entry.group))]).toEqual([...GROUPS]);
    expect(real.find((entry) => entry.name === 'rocket')).toEqual({
      emoji: '🚀',
      name: 'rocket',
      slug: 'rocket',
      group: 'travel_places',
    });
    render(UI, { props: { ...uiProps('emoji'), load: loadEmoji }, context: toolContextEntries() });
    expect(await screen.findByRole('button', { name: 'rocket' })).toBeTruthy();
    const total = screen.getAllByRole('button').length;
    expect(total).toBe(1_914);
    expect(within(screen.getByRole('region', { name: 'Flags' })).getAllByRole('button')).toHaveLength(270);
  });
});
