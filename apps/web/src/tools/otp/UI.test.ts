import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMode } from '../../lib/runMode.ts';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

// Wraps the real run helper so the tests can count how often a view asks the worker for a result.
vi.mock('../../lib/runMode.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../lib/runMode.ts')>();
  return { ...original, runMode: vi.fn(original.runMode) };
});
const runsOf = (id: string) => vi.mocked(runMode).mock.calls.filter(([, mode]) => mode.id === id).length;

// RFC 6238 secret ("12345678901234567890"); at 59 s: 287082, previous 755224, next 359152.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const TIMERS = ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const;

function at(seconds: number): void {
  vi.useFakeTimers({ toFake: [...TIMERS], now: seconds * 1000 });
}

/** Lets the debounce, the worker round trip and the re-render happen. */
async function settle(ms = 400): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

const secretField = () => screen.getByLabelText('Secret', { exact: true });
const codeOf = (name: string) => screen.getByRole('region', { name }).querySelector('[data-code]')?.textContent;

beforeEach(() => {
  vi.mocked(runMode).mockClear();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/otp');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OTP generate view', () => {
  it('shows the three codes and the time left for a secret', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(codeOf('Current')).toBe('287082');
    expect(codeOf('Previous')).toBe('755224');
    expect(codeOf('Next')).toBe('359152');
    expect(screen.getByText('1 s')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Time left in this period' })).toBeTruthy();
  });

  it('shows nothing, and no error, for an empty secret', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await settle();
    expect(screen.queryByRole('region', { name: 'Current' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(secretField().getAttribute('aria-invalid')).toBeNull();
  });

  it('shows the field error for an invalid secret', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: 'not base32!' } });
    await settle();
    expect(secretField().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/must be base32 text/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Current' })).toBeNull();
  });

  it('counts down every second and moves to the next code when the period ends, without any input', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(codeOf('Current')).toBe('287082');
    // Clock is now at 59.4 s; the period ends at 60 s.
    await settle(1000);
    expect(codeOf('Current')).toBe('359152');
    expect(codeOf('Previous')).toBe('287082');
    expect(screen.getByText('30 s')).toBeTruthy();
    await settle(5000);
    expect(screen.getByText('25 s')).toBeTruthy();
  });

  it('runs the mode once per input and once more at the rollover, not on every tick', async () => {
    at(9);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(runsOf('generate')).toBe(1);
    await settle(10_000);
    expect(runsOf('generate')).toBe(1);
    // The period ends at 30 s; the clock is at about 19.4 s.
    await settle(11_000);
    expect(runsOf('generate')).toBe(2);
    expect(codeOf('Current')).toBe('287082');
  });

  it('measures the time left on the clock, not by counting ticks (throttled timers)', async () => {
    at(9);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(screen.getByText('21 s')).toBeTruthy();
    // A background tab: the clock moves by 10 s but only one timer callback arrives.
    vi.setSystemTime(Date.now() + 9_000);
    await settle(1000);
    expect(screen.getByText('11 s')).toBeTruthy();
    expect(runsOf('generate')).toBe(1);
  });

  it('never shows more time than the period right after a re-run between two ticks', async () => {
    at(9);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    // The clock ticks at about x.15 s; the period rolled over at 30 s and the clock is now at about 30.5 s.
    await settle(21_100);
    expect(screen.getByText('30 s')).toBeTruthy();
    // Every value the countdown shows, including one replaced within the same tick (the clock refreshes on a new
    // result, but only after the new start time has already been rendered against the old clock).
    const shown = new Set<string>();
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.oldValue !== null) shown.add(r.oldValue);
        shown.add(r.target.textContent ?? '');
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
    });
    // A new input runs at about 30.65 s, after the last tick at 30.15 s; the next tick comes at 31.15 s.
    await fireEvent.input(secretField(), { target: { value: SECRET.toLowerCase() } });
    await settle(300);
    observer.disconnect();
    expect(runsOf('generate')).toBe(3);
    expect(shown).not.toContain('31 s');
    expect(screen.getByText('30 s')).toBeTruthy();
  });

  it('re-runs once when a single late tick lands after the period ended', async () => {
    at(9);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(codeOf('Current')).toBe('755224');
    vi.setSystemTime(40_000);
    await settle(1000);
    expect(runsOf('generate')).toBe(2);
    expect(codeOf('Current')).toBe('287082');
  });

  it('re-runs at once when the page becomes visible again after the period ended', async () => {
    at(9);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    vi.setSystemTime(40_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle(50);
    expect(runsOf('generate')).toBe(2);
    expect(codeOf('Current')).toBe('287082');
  });

  it('stops its timer when the view is destroyed', async () => {
    at(59);
    const { unmount } = render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await settle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fills in a new random secret', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await settle();
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Current' })).toBeTruthy();
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Show Secret' }));
    expect(secretField().tagName).toBe('TEXTAREA');
    expect((secretField() as HTMLTextAreaElement).value).toMatch(/^[A-Z2-7]{32}$/);
  });
});

describe('OTP verify view', () => {
  async function verify(code: string, windowSize = '1'): Promise<void> {
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await fireEvent.input(screen.getByLabelText('Code', { exact: true }), { target: { value: code } });
    await fireEvent.input(screen.getByLabelText('Tolerance (periods either side)'), { target: { value: windowSize } });
    await settle();
  }

  it('names the period offset of a valid code', async () => {
    at(59);
    render(UI, { props: uiProps('otp', 'mode=verify'), context: toolContextEntries() });
    await verify('287082');
    expect(screen.getByText('Valid (this period)')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Code', { exact: true }), { target: { value: '755224' } });
    await settle();
    expect(screen.getByText('Valid (1 period earlier)')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Code', { exact: true }), { target: { value: '359152' } });
    await settle();
    expect(screen.getByText('Valid (1 period later)')).toBeTruthy();
  });

  it('rejects a wrong code and a code outside the tolerance', async () => {
    at(59);
    render(UI, { props: uiProps('otp', 'mode=verify'), context: toolContextEntries() });
    await verify('000000');
    expect(screen.getByText('Not valid')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Code', { exact: true }), { target: { value: '755224' } });
    await fireEvent.input(screen.getByLabelText('Tolerance (periods either side)'), { target: { value: '0' } });
    await settle();
    expect(screen.getByText('Not valid')).toBeTruthy();
  });

  it('drops a verdict when its period has ended and computes it again', async () => {
    at(9);
    render(UI, { props: uiProps('otp', 'mode=verify'), context: toolContextEntries() });
    // 755224 is the code of the period 0 to 30 s; with a tolerance of 0 it is valid only in that period.
    await verify('755224', '0');
    expect(screen.getByText('Valid (this period)')).toBeTruthy();
    vi.setSystemTime(40_000);
    await settle(1000);
    expect(screen.getByText('Not valid')).toBeTruthy();
    expect(screen.queryByText('Valid (this period)')).toBeNull();
  });

  it('keeps the secret when switching between the tabs', async () => {
    at(59);
    render(UI, { props: uiProps('otp'), context: toolContextEntries() });
    await fireEvent.input(secretField(), { target: { value: SECRET } });
    await fireEvent.click(screen.getByRole('tab', { name: 'Verify' }));
    expect((secretField() as HTMLInputElement).value).toBe(SECRET);
  });
});

describe('OTP secrecy', () => {
  it('keeps the secret and the codes out of the URL, storage, attributes and the API example', async () => {
    at(59);
    const { container } = render(UI, {
      props: uiProps('otp'),
      context: toolContextEntries({ apiEnabled: true }),
    });
    // Not the RFC secret: that one is the manifest's example and so legitimately appears in the API example.
    const own = 'JBSWY3DPEHPK3PXP';
    await fireEvent.input(secretField(), { target: { value: own } });
    await settle();
    const shown = ['Previous', 'Current', 'Next'].map((name) => codeOf(name) ?? '');
    expect(shown.every((code) => /^\d{6}$/.test(code))).toBe(true);
    await fireEvent.click(screen.getByRole('tab', { name: 'Verify' }));
    await fireEvent.input(screen.getByLabelText('Code', { exact: true }), { target: { value: shown[1] } });
    await settle();
    expect(screen.getByText('Valid (this period)')).toBeTruthy();

    const secrets = [own, ...shown];
    const stored = [localStorage, sessionStorage]
      .flatMap((storage) => Object.keys(storage).map((key) => `${key}=${storage.getItem(key) ?? ''}`))
      .join('\n');
    const attributes = [...container.querySelectorAll('*')]
      .flatMap((element) => [...element.attributes].map((a) => a.value))
      .join('\n');
    const apiTexts = [...container.querySelectorAll('details')].map((d) => d.textContent).join('\n');
    expect(apiTexts).toContain('/api/v1/otp/');
    for (const secret of secrets) {
      expect(location.href).not.toContain(secret);
      expect(stored).not.toContain(secret);
      expect(attributes).not.toContain(secret);
      expect(document.title).not.toContain(secret);
      expect(apiTexts).not.toContain(secret);
    }
  });
});
