import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import type { DeviceSource } from './readDevice.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/device-info');
});

const fake = (): DeviceSource => ({
  screen: {
    width: 1920,
    height: 1080,
    availWidth: 1920,
    availHeight: 1040,
    colorDepth: 24,
    orientation: { type: 'landscape-primary' },
  },
  window: { innerWidth: 1200, innerHeight: 800, devicePixelRatio: 2 },
  navigator: {
    userAgent: '<b>Mozilla/5.0 Test</b>',
    language: 'en-US',
    languages: ['en-US', 'de'],
    platform: 'MacIntel',
    vendor: 'Apple',
    hardwareConcurrency: 8,
    maxTouchPoints: 0,
    cookieEnabled: true,
    onLine: false,
    deviceMemory: 8,
  },
  timeZone: () => 'Europe/Zurich',
});

const mount = (source: DeviceSource, orientation?: EventTarget) =>
  render(UI, {
    props: { ...uiProps('device-info'), source: () => source, orientation },
    context: toolContextEntries(),
  });
const cell = (label: string) => {
  const row = within(screen.getByRole('table', { name: 'Screen and system' }))
    .getAllByRole('row')
    .find((entry) => within(entry).queryByRole('rowheader')?.textContent === label);
  if (!row) throw new Error(`no row ${label}`);
  return within(row).getByRole('cell').textContent;
};

describe('Device info UI', () => {
  it('shows the rows with their labels', () => {
    mount(fake());
    expect(cell('Screen size')).toBe('1920 × 1080');
    expect(cell('Pixel ratio')).toBe('2');
    expect(cell('Languages')).toBe('en-US, de');
    expect(cell('Cookies enabled')).toBe('Yes');
    expect(cell('Online')).toBe('No');
    expect(cell('Time zone')).toBe('Europe/Zurich');
  });

  it('shows the user agent as text, not as markup', () => {
    mount(fake());
    expect(cell('User agent')).toBe('<b>Mozilla/5.0 Test</b>');
    expect(screen.getByRole('table', { name: 'Screen and system' }).querySelector('b')).toBeNull();
  });

  it('shows a dash for a value the browser lacks, and nothing throws', () => {
    const source = fake();
    delete source.screen.orientation;
    delete source.navigator.deviceMemory;
    source.timeZone = () => {
      throw new RangeError('no Intl');
    };
    mount(source);
    expect(cell('Orientation')).toBe('– Not reported by this browser');
    expect(cell('Memory (GiB, rounded)')).toBe('– Not reported by this browser');
    expect(cell('Time zone')).toBe('– Not reported by this browser');
    expect(cell('Screen size')).toBe('1920 × 1080');
  });

  it('reads again on resize', async () => {
    const source = fake();
    mount(source);
    source.window.innerWidth = 640;
    await fireEvent(window, new Event('resize'));
    expect(cell('Window size')).toBe('640 × 800');
  });

  it('reads again when the orientation changes', async () => {
    const source = fake();
    const orientation = new EventTarget();
    mount(source, orientation);
    source.screen.orientation = { type: 'portrait-primary' };
    orientation.dispatchEvent(new Event('change'));
    await tick();
    expect(cell('Orientation')).toBe('portrait-primary');
  });

  it('removes both listeners on unmount', () => {
    const orientation = new EventTarget();
    const addOrientation = vi.spyOn(orientation, 'addEventListener');
    const removeOrientation = vi.spyOn(orientation, 'removeEventListener');
    const addWindow = vi.spyOn(window, 'addEventListener');
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    try {
      const { unmount } = mount(fake(), orientation);
      unmount();
      expect(addOrientation.mock.calls.map(([type]) => type)).toEqual(['change']);
      expect(removeOrientation.mock.calls).toEqual(addOrientation.mock.calls);
      const resizeAdded = addWindow.mock.calls.filter(([type]) => type === 'resize');
      expect(resizeAdded).toHaveLength(1);
      expect(removeWindow.mock.calls.filter(([type]) => type === 'resize')).toEqual(resizeAdded);
    } finally {
      addOrientation.mockRestore();
      removeOrientation.mockRestore();
      addWindow.mockRestore();
      removeWindow.mockRestore();
    }
  });

  it('touches neither URL nor storage', () => {
    mount(fake());
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
