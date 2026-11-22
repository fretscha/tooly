import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

// A hand-driven clock and frame queue: nothing here reads the real time, so the elapsed time can only come from
// the injected clock.
let clock = 0;
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const advance = (milliseconds: number) => {
  clock += milliseconds;
};
const frame = async () => {
  const due = [...frames.values()];
  frames.clear();
  for (const callback of due) callback(clock);
  await tick();
};

beforeEach(() => {
  clock = 5_000;
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id);
  });
  localStorage.clear();
  history.replaceState(null, '', '/stopwatch');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const mount = () => render(UI, { props: { ...uiProps('stopwatch'), now: () => clock }, context: toolContextEntries() });
const display = () => screen.getByRole('timer').textContent;
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const lapRows = () =>
  within(screen.getByRole('table', { name: 'Laps' }))
    .queryAllByRole('row')
    .slice(1);

describe('Stopwatch UI', () => {
  it('starts at zero with the timer silent for screen readers', () => {
    mount();
    expect(display()).toBe('00:00.000');
    expect(screen.getByRole('timer').getAttribute('aria-live')).toBe('off');
  });

  it('counts while running, holds when stopped and carries on from the held time', async () => {
    mount();
    await fireEvent.click(button('Start'));
    advance(1_500);
    await frame();
    expect(display()).toBe('00:01.500');

    await fireEvent.click(button('Stop'));
    advance(10_000);
    await frame();
    expect(display()).toBe('00:01.500');
    expect(frames.size).toBe(0);

    await fireEvent.click(button('Start'));
    advance(500);
    await frame();
    expect(display()).toBe('00:02.000');
  });

  it('takes the time from the clock, not from the number of frames', async () => {
    mount();
    await fireEvent.click(button('Start'));
    advance(3_600_000);
    await frame();
    expect(display()).toBe('1:00:00.000');
  });

  it('records laps with the lap time and the total', async () => {
    mount();
    await fireEvent.click(button('Start'));
    advance(1_200);
    await fireEvent.click(button('Lap'));
    advance(2_300);
    await fireEvent.click(button('Lap'));
    expect(lapRows().map((row) => row.textContent)).toEqual(['100:01.20000:01.200', '200:02.30000:03.500']);
    expect(
      within(screen.getByRole('table', { name: 'Laps' }))
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Lap', 'Lap time', 'Total']);
  });

  it('disables reset until something was measured, then clears time and laps', async () => {
    mount();
    expect(button('Reset').disabled).toBe(true);
    await fireEvent.click(button('Start'));
    advance(700);
    await fireEvent.click(button('Lap'));
    await fireEvent.click(button('Stop'));
    expect(button('Reset').disabled).toBe(false);
    await fireEvent.click(button('Reset'));
    expect(display()).toBe('00:00.000');
    expect(screen.queryByRole('table', { name: 'Laps' })).toBeNull();
    expect(button('Reset').disabled).toBe(true);
  });

  it('allows laps only while running, and at most 1,000 of them', async () => {
    mount();
    expect(button('Lap').disabled).toBe(true);
    await fireEvent.click(button('Start'));
    for (let i = 0; i < 1_000; i += 1) await fireEvent.click(button('Lap'));
    expect(lapRows()).toHaveLength(1_000);
    expect(button('Lap').disabled).toBe(true);
  });

  it('cancels the frame loop on stop and on unmount, and touches neither URL nor storage', async () => {
    const { unmount } = mount();
    await fireEvent.click(button('Start'));
    advance(100);
    await frame();
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('enables reset after any start, also one that is stopped within the same millisecond', async () => {
    mount();
    await fireEvent.click(button('Start'));
    await fireEvent.click(button('Stop'));
    expect(display()).toBe('00:00.000');
    expect(button('Reset').disabled).toBe(false);
    await fireEvent.click(button('Reset'));
    expect(button('Reset').disabled).toBe(true);
  });
});
