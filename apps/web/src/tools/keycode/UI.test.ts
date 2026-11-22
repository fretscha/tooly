/* eslint-disable @typescript-eslint/no-deprecated -- the legacy `keyCode` is what this page exists to show */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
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
const press = async (init: KeyboardEventInit & { keyCode?: number }, target: EventTarget = window) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  // jsdom ignores keyCode in the init dictionary; the page reads it from the event.
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  target.dispatchEvent(event);
  await tick();
  return event;
};
const table = () => screen.getByRole('table', { name: 'Last key' });
const cell = (label: string) => {
  const row = within(table())
    .getAllByRole('row')
    .find((entry) => within(entry).getByRole('rowheader').textContent === label);
  if (!row) throw new Error(`no row ${label}`);
  return within(row).getByRole('cell').textContent;
};
const announcement = () => screen.getByTestId('keycode-announcement').textContent;

describe('Key codes UI', () => {
  it('says what to do before any key was pressed', () => {
    mount();
    expect(screen.getByText('Press any key to see what the keyboard reports.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(announcement()).toBe('');
  });

  it('shows the rows of a pressed key, with the key code labelled as legacy', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', keyCode: 65, ctrlKey: true, shiftKey: true });
    expect(cell('Key')).toBe('a');
    expect(cell('Code')).toBe('KeyA');
    expect(cell('Key code (legacy)')).toBe('65');
    expect(cell('Location')).toBe('Standard');
    expect(cell('Modifiers')).toBe('Ctrl, Shift');
    expect(cell('Repeat')).toBe('No');
    expect(screen.queryByText('Press any key to see what the keyboard reports.')).toBeNull();
  });

  it('shows a key of one space as the word Space', async () => {
    mount();
    await press({ key: ' ', code: 'Space', keyCode: 32 });
    expect(cell('Key')).toBe('Space');
  });

  it('shows an input method composition key as it comes, and names no modifiers as None', async () => {
    mount();
    await press({ key: 'Process', code: 'KeyK', keyCode: 229 });
    expect(cell('Key')).toBe('Process');
    expect(cell('Key code (legacy)')).toBe('229');
    expect(cell('Modifiers')).toBe('None');
  });

  it('shows text that looks like markup as text', async () => {
    mount();
    await press({ key: '<img src=x onerror=alert(1)>', code: 'KeyX', keyCode: 1 });
    expect(cell('Key')).toBe('<img src=x onerror=alert(1)>');
    expect(table().querySelector('img')).toBeNull();
  });

  it('does not trap the keyboard: no default action is cancelled, also for Tab', async () => {
    mount();
    for (const init of [
      { key: 'Tab', code: 'Tab', keyCode: 9 },
      { key: 'a', code: 'KeyA', keyCode: 65 },
      { key: 'F5', code: 'F5', keyCode: 116 },
    ]) {
      const event = await press(init);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it('keeps focus moving: focus stays where the browser puts it', async () => {
    const { container } = mount();
    const first = document.createElement('button');
    document.body.append(first);
    first.focus();
    await press({ key: 'Tab', code: 'Tab', keyCode: 9 }, first);
    expect(document.activeElement).toBe(first);
    expect(container.querySelector('[tabindex]')).toBeNull();
    first.remove();
  });

  it('also shows keys typed while a text field has the focus, and leaves the field alone', async () => {
    mount();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    const event = await press({ key: 'q', code: 'KeyQ', keyCode: 81 }, field);
    expect(cell('Key')).toBe('q');
    expect(event.defaultPrevented).toBe(false);
    field.remove();
  });

  it('announces a key once per press, not for each auto-repeat event, but still shows the repeat', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', keyCode: 65 });
    expect(announcement()).toBe('Key a, code KeyA');
    await press({ key: 'a', code: 'KeyA', keyCode: 65, repeat: true });
    await press({ key: 'a', code: 'KeyA', keyCode: 65, repeat: true });
    expect(announcement()).toBe('Key a, code KeyA');
    expect(cell('Repeat')).toBe('Yes');
    await press({ key: 'b', code: 'KeyB', keyCode: 66 });
    expect(announcement()).toBe('Key b, code KeyB');
  });

  it('announces in a polite live region', () => {
    mount();
    const region = screen.getByTestId('keycode-announcement');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
  });

  it('announces a repeated press of the same key again after a release in between', async () => {
    mount();
    await press({ key: 'a', code: 'KeyA', keyCode: 65 });
    await press({ key: 'b', code: 'KeyB', keyCode: 66 });
    await press({ key: 'a', code: 'KeyA', keyCode: 65 });
    expect(announcement()).toBe('Key a, code KeyA');
  });

  it('removes its listener on unmount and touches neither URL nor storage', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    try {
      const { unmount } = mount();
      await press({ key: 'a', code: 'KeyA', keyCode: 65 });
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

  it('does not react to a key pressed after unmount', async () => {
    const { unmount } = mount();
    unmount();
    await fireEvent.keyDown(window, { key: 'a' });
    expect(screen.queryByRole('table')).toBeNull();
  });
});
