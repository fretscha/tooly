import { render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/keycode');
});

const mount = () => render(UI, { props: uiProps('keycode'), context: toolContextEntries() });
interface Press extends KeyboardEventInit {
  legacy?: number;
}
const press = async (init: Press, target: EventTarget = window) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  // jsdom ignores keyCode in the init dictionary; the page reads it from the event.
  if (init.legacy !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: init.legacy });
  }
  target.dispatchEvent(event);
  await tick();
  return event;
};
const table = () => screen.getByRole('table', { name: 'Last key' });
const cell = (label: string) => {
  const row = within(table())
    .getAllByRole('row')
    .find((entry) => within(entry).queryByRole('rowheader')?.textContent === label);
  if (!row) throw new Error(`no row ${label}`);
  return within(row).getByRole('cell').textContent;
};
const announcement = () => screen.getByTestId('keycode-announcement').textContent;

describe('Key codes UI', () => {
  it('says what to do before any key was pressed', () => {
    mount();
    expect(screen.getByText(/^Press any key to see what the keyboard reports\./)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(announcement()).toBe('');
  });

  it('shows the rows of a pressed key, with the key code labelled as legacy', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', legacy: 65, ctrlKey: true, shiftKey: true });
    expect(cell('Key')).toBe('a');
    expect(cell('Code')).toBe('KeyA');
    expect(cell('Key code (legacy)')).toBe('65');
    expect(cell('Location')).toBe('Standard');
    expect(cell('Modifiers')).toBe('Ctrl, Shift');
    expect(cell('Repeat')).toBe('No');
    expect(screen.queryByText(/^Press any key/)).toBeNull();
  });

  it('shows a key of one space as the word Space', async () => {
    mount();
    await press({ key: ' ', code: 'Space', legacy: 32 });
    expect(cell('Key')).toBe('Space');
  });

  it('shows an input method composition key as it comes, and names no modifiers as None', async () => {
    mount();
    await press({ key: 'Process', code: 'KeyK', legacy: 229 });
    expect(cell('Key')).toBe('Process');
    expect(cell('Key code (legacy)')).toBe('229');
    expect(cell('Modifiers')).toBe('None');
  });

  it('shows text that looks like markup as text', async () => {
    mount();
    await press({ key: '<img src=x onerror=alert(1)>', code: 'KeyX', legacy: 1 });
    expect(cell('Key')).toBe('<img src=x onerror=alert(1)>');
    expect(table().querySelector('img')).toBeNull();
  });

  it('does not trap the keyboard: no default action is cancelled, also for Tab', async () => {
    mount();
    for (const init of [
      { key: 'Tab', code: 'Tab', legacy: 9 },
      { key: 'a', code: 'KeyA', legacy: 65 },
      { key: 'F5', code: 'F5', legacy: 116 },
    ]) {
      const event = await press(init);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it.each([
    ['an input', () => document.createElement('input')],
    ['a textarea', () => document.createElement('textarea')],
    ['a select', () => document.createElement('select')],
    [
      'a contenteditable element',
      () => {
        const element = document.createElement('div');
        element.setAttribute('contenteditable', 'true');
        return element;
      },
    ],
    [
      'a child of a contenteditable element',
      () => {
        const element = document.createElement('div');
        element.setAttribute('contenteditable', '');
        const child = document.createElement('span');
        element.append(child);
        return child;
      },
    ],
  ])('ignores a key pressed in %s: not shown, not announced, not cancelled', async (_name, make) => {
    mount();
    const field = make();
    const root = field.parentElement ?? field;
    document.body.append(root);
    const event = await press({ key: 'q', code: 'KeyQ', legacy: 81 }, field);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/Press any key/)).toBeTruthy();
    expect(announcement()).toBe('');
    expect(event.defaultPrevented).toBe(false);
    root.remove();
  });

  it('keeps showing what an ignored field key did not replace', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', legacy: 65 });
    const field = document.createElement('input');
    document.body.append(field);
    await press({ key: 'q', code: 'KeyQ', legacy: 81 }, field);
    expect(cell('Key')).toBe('a');
    expect(announcement()).toBe('Key a, code KeyA');
    field.remove();
  });

  it.each([
    ['the body', () => document.body],
    ['a button', () => document.createElement('button')],
  ])('shows a key pressed on %s', async (_name, make) => {
    mount();
    const element = make();
    if (element !== document.body) document.body.append(element);
    await press({ key: 'q', code: 'KeyQ', legacy: 81 }, element);
    expect(cell('Key')).toBe('q');
    if (element !== document.body) element.remove();
  });

  it('announces the same key pressed twice, by replacing the announcement node on each press', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', legacy: 65 });
    const region = screen.getByTestId('keycode-announcement');
    const first = region.firstElementChild;
    expect(first?.textContent).toBe('Key a, code KeyA');
    await press({ key: 'a', code: 'KeyA', legacy: 65 });
    const second = region.firstElementChild;
    expect(second?.textContent).toBe('Key a, code KeyA');
    expect(second).not.toBe(first);
    // An auto-repeat event leaves the node alone.
    await press({ key: 'a', code: 'KeyA', legacy: 65, repeat: true });
    expect(region.firstElementChild).toBe(second);
  });

  it('announces a key once per press, not for each auto-repeat event, but still shows the repeat', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', legacy: 65 });
    expect(announcement()).toBe('Key a, code KeyA');
    await press({ key: 'a', code: 'KeyA', legacy: 65, repeat: true });
    await press({ key: 'a', code: 'KeyA', legacy: 65, repeat: true });
    expect(announcement()).toBe('Key a, code KeyA');
    expect(cell('Repeat')).toBe('Yes');
    await press({ key: 'b', code: 'KeyB', legacy: 66 });
    expect(announcement()).toBe('Key b, code KeyB');
  });

  it('announces in a polite live region', () => {
    mount();
    const region = screen.getByTestId('keycode-announcement');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
  });

  it('removes its listener on unmount and touches neither URL nor storage', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    try {
      const { unmount } = mount();
      await press({ key: 'a', code: 'KeyA', legacy: 65 });
      const added = add.mock.calls.filter(([type]) => type === 'keydown');
      expect(added).toHaveLength(1);
      unmount();
      expect(remove.mock.calls.filter(([type]) => type === 'keydown').map(([, fn]) => fn)).toEqual(
        added.map(([, fn]) => fn),
      );
    } finally {
      add.mockRestore();
      remove.mockRestore();
    }
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
