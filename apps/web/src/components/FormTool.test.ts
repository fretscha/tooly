import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBrowserMode } from '../lib/browserModes.ts';
import type { Locale } from '../lib/locale.ts';
import { setInlineModeLoader } from '../lib/runMode.ts';
import { toolContextEntries, type ToolEnv } from '../lib/toolContext.ts';
import { toolUiMeta } from '../lib/toolMeta.ts';
import { SETTINGS_DELAY_MS } from '../lib/toolState.ts';
import type { ToolUiProps } from '../tools/types.ts';
import { formFixtureLabels, formFixtureTool, formServerFixture, runs } from './formFixtures.ts';
import FormTool from './FormTool.svelte';

// The fixture is a browser tool, so FormTool loads its spec through SPECS like a real one.
vi.mock('../tools/specs.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../tools/specs.ts')>();
  const { formFixtureSpec } = await import('./formFixtures.ts');
  return { SPECS: { ...original.SPECS, 'zz-form': () => Promise.resolve(formFixtureSpec) } };
});

beforeAll(() => {
  setInlineModeLoader(async (slug, modeId) =>
    slug === 'zz-form' ? formFixtureTool.modes.find((mode) => mode.id === modeId) : loadBrowserMode(slug, modeId),
  );
});
afterAll(() => {
  setInlineModeLoader(loadBrowserMode);
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/zz-form');
  runs.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
});

function props(query = '', labels: Record<string, string> = formFixtureLabels, locale: Locale = 'en'): ToolUiProps {
  const params = new URLSearchParams(query);
  return {
    tool: { ...toolUiMeta(formFixtureTool, locale), labels },
    initialMode: params.get('mode') ?? undefined,
    initialParams: params,
  };
}

function show(query = '', env: Partial<ToolEnv> = {}, labels?: Record<string, string>) {
  return render(FormTool, { props: props(query, labels, env.locale), context: toolContextEntries(env) });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('FormTool controls', () => {
  it('renders one labelled control per field, using the shared components, and the mode tabs', async () => {
    show();
    const text = await screen.findByLabelText('Your text');
    expect(text.tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText<HTMLInputElement>('Name').type).toBe('text');
    const kind = screen.getByLabelText<HTMLSelectElement>('Kind');
    expect([...kind.options].map((option) => [option.value, option.text])).toEqual([
      ['a', 'Option A'],
      ['b', 'b'],
    ]);
    const kinds = screen.getByRole('group', { name: 'Kinds' });
    expect(
      within(kinds)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('id')),
    ).toHaveLength(2);
    const count = screen.getByLabelText<HTMLInputElement>('Count');
    expect([count.type, count.min, count.max, count.step, count.value]).toEqual(['number', '1', '9', '1', '2']);
    // Not an integer field, so any fraction may be entered.
    expect(screen.getByLabelText<HTMLInputElement>('Ratio').step).toBe('any');
    expect(screen.getByRole('checkbox', { name: 'Strict' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Output name').type).toBe('text');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').readOnly).toBe(true);
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent.trim())).toEqual(['Live', 'Stats', 'Sign', 'Bin']);
  });

  it('falls back to the field name when a label message is missing', async () => {
    show('', {}, {});
    expect(await screen.findByLabelText('name')).toBeTruthy();
    expect(screen.getByLabelText('count')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'strict' })).toBeTruthy();
  });

  it('shows a secret field as a password input and a file field as a file drop', async () => {
    show('mode=sign');
    expect((await screen.findByLabelText<HTMLInputElement>('Key')).type).toBe('password');
    await fireEvent.click(screen.getByRole('tab', { name: 'Bin' }));
    expect(screen.getByLabelText<HTMLInputElement>(/^File/, { selector: 'input' }).type).toBe('file');
  });
});

describe('FormTool runs', () => {
  it('runs a live mode once, 150 ms after the last change', async () => {
    show();
    const text = await screen.findByLabelText('Your text');
    for (const value of ['h', 'he', 'hey']) await fireEvent.input(text, { target: { value } });
    await pause(50);
    expect(runs).toHaveLength(0);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('hey||a||2|false');
    });
    expect(runs).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  it('keeps the option order in a checkbox group, whatever order the boxes are ticked in', async () => {
    show();
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 't' } });
    const kinds = screen.getByRole('group', { name: 'Kinds' });
    await fireEvent.click(within(kinds).getByRole('checkbox', { name: 'b' }));
    await fireEvent.click(within(kinds).getByRole('checkbox', { name: 'a' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('t||a|a+b|2|false');
    });
    await fireEvent.click(within(kinds).getByRole('checkbox', { name: 'a' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('t||a|b|2|false');
    });
  });

  it('treats a cleared number field as unset, so the default applies', async () => {
    show('count=3');
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 't' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('t||a||3|false');
    });
    await fireEvent.input(screen.getByLabelText('Count'), { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('t||a||2|false');
    });
    expect(runs.at(-1)?.input).toMatchObject({ count: 2 });
  });

  it('runs a submit mode only on its button', async () => {
    show('mode=sign');
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 'hi' } });
    await fireEvent.input(screen.getByLabelText('Key'), { target: { value: 'k' } });
    await pause(300);
    expect(runs).toHaveLength(0);
    await fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('signed:hi:1');
    });
    expect(runs).toHaveLength(1);
  });

  it('shows a tool error for a field next to that field, and other errors in the banner', async () => {
    show();
    const text = await screen.findByLabelText('Your text');
    await fireEvent.input(text, { target: { value: 'bad' } });
    await waitFor(() => {
      expect(document.getElementById(`${text.id}-error`)?.textContent).toBe('The text is bad.');
    });
    expect(text.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByTestId('tool-error')).toBeNull();
    await fireEvent.input(text, { target: { value: 'boom' } });
    await waitFor(() => {
      expect(screen.getByTestId('tool-error').textContent).toContain('Something else went wrong.');
    });
    expect(document.getElementById(`${text.id}-error`)?.textContent).toBe('');
  });

  it('words a validation failure the localised way, next to its field', async () => {
    show();
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 'x' } });
    const count = screen.getByLabelText('Count');
    await fireEvent.input(count, { target: { value: '12' } });
    await waitFor(() => {
      expect(document.getElementById(`${count.id}-error`)?.textContent).toBe('Expected value: <=9');
    });
    expect(runs).toHaveLength(0);
  });
});

describe('FormTool state', () => {
  it('reads urlFields from the URL, writes them back and remembers persistFields', async () => {
    show('kind=b&count=3');
    expect((await screen.findByLabelText<HTMLSelectElement>('Kind')).value).toBe('b');
    expect(screen.getByLabelText<HTMLInputElement>('Count').value).toBe('3');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Strict' }));
    await fireEvent.input(screen.getByLabelText('Your text'), { target: { value: 'not in the url' } });
    await waitFor(() => {
      expect(localStorage.getItem('tooly:tool:zz-form')).toBe('{"mode":"live","fields":{"live":{"strict":true}}}');
    });
    expect(location.search).toBe('?kind=b&count=3');
  });

  it('keeps a secret value out of the URL, storage, the title and every attribute', async () => {
    const secret = 'TOPSECRET-4711';
    const { container } = show('mode=sign');
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 'hi' } });
    await fireEvent.input(screen.getByLabelText('Key'), { target: { value: secret } });
    await fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result text').value).toBe('signed:hi:14');
    });
    // Revealing turns the control into a textarea; the value must stay a property there too.
    await fireEvent.click(screen.getByRole('button', { name: 'Show Key' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Key').value).toBe(secret);
    await pause(SETTINGS_DELAY_MS + 50);

    expect(location.href).not.toContain(secret);
    expect(document.title).not.toContain(secret);
    for (const storage of [localStorage, sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index) ?? '';
        expect(key + (storage.getItem(key) ?? '')).not.toContain(secret);
      }
    }
    const attributes = [...container.querySelectorAll('*')].flatMap((element) =>
      [...element.attributes].map((attribute) => `${element.tagName} ${attribute.name}=${attribute.value}`),
    );
    expect(attributes.length).toBeGreaterThan(50);
    expect(attributes.filter((attribute) => attribute.includes(secret))).toEqual([]);
  });
});

describe('FormTool output', () => {
  it('shows a structured result through ResultView', async () => {
    show('mode=stats');
    await fireEvent.input(await screen.findByLabelText('Your text'), { target: { value: 'ab <b>x</b>' } });
    const words = await screen.findByRole('list', { name: 'Words' });
    expect(
      within(words)
        .getAllByRole('listitem')
        .map((item) => item.querySelector('span')?.textContent),
    ).toEqual(['ab', '<b>x</b>']);
    const table = screen.getByRole('table', { name: 'Rows' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent.trim()),
    ).toEqual(['Word', 'Size']);
    expect(screen.getByText('Length')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Output' }).querySelector('b')).toBeNull();
  });

  it('offers a file result as a download with its size and media type', async () => {
    show('mode=bin');
    const input = await screen.findByLabelText<HTMLInputElement>(/^File/, { selector: 'input' });
    const file = new File([new Uint8Array([1, 2, 3])], 'x.bin');
    await fireEvent.change(input, { target: { files: [file] } });
    const region = await screen.findByRole('region', { name: 'Output' });
    await waitFor(() => {
      expect(within(region).getByRole('button', { name: 'Download' })).toBeTruthy();
    });
    const terms = [...region.querySelectorAll('dt')].map((dt) => dt.textContent.trim());
    const values = [...region.querySelectorAll('dd')].map((dd) => dd.textContent.trim());
    expect(terms).toEqual(['Bytes', 'Media type']);
    expect(values).toEqual(['3 bytes', 'application/octet-stream']);
  });

  it('shows "Use via API" under the same conditions as the custom UIs', async () => {
    const { unmount } = show('', { apiEnabled: true });
    await screen.findByLabelText('Your text');
    expect(screen.getByText('Use via API')).toBeTruthy();
    unmount();
    show('', { apiEnabled: false });
    await screen.findByLabelText('Your text');
    expect(screen.queryByText('Use via API')).toBeNull();
  });

  it('uses the German texts of the page', async () => {
    show('mode=sign', { locale: 'de' });
    expect(await screen.findByRole('button', { name: 'Ausführen' })).toBeTruthy();
  });

  it('shows a load error when a browser tool has no spec', async () => {
    const meta = { ...props().tool, slug: 'zz-missing' };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(FormTool, { props: { ...props(), tool: meta }, context: toolContextEntries() });
    expect(await screen.findByText('The tool could not be loaded. Reload the page to try again.')).toBeTruthy();
  });
});

describe('FormTool for a server tool', () => {
  const serverProps = (query = ''): ToolUiProps => {
    const params = new URLSearchParams(query);
    const meta = toolUiMeta(formServerFixture, 'en');
    const labels = { tool_zz_form_server_field_host: 'Host', tool_zz_form_server_field_port: 'Port' };
    return { tool: { ...meta, labels }, initialMode: undefined, initialParams: params };
  };

  it('works from build-time metadata and posts once, on submit', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ text: 'reachable' }), { headers: { 'content-type': 'application/json' } }),
      );
    history.replaceState(null, '', '/zz-form-server');
    render(FormTool, {
      props: serverProps('host=example.org&port=2.5'),
      context: toolContextEntries({ serverTools: true, apiEnabled: true }),
    });
    const host = await screen.findByLabelText<HTMLInputElement>('Host');
    expect(host.value).toBe('example.org');
    // Not an integer, so dropped like any invalid URL value.
    expect(screen.getByLabelText<HTMLInputElement>('Port').value).toBe('443');
    expect(screen.getByText('Runs on the server')).toBeTruthy();
    expect(screen.getByText('Use via API')).toBeTruthy();
    await pause(300);
    expect(fetchSpy).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('text').value).toBe('reachable');
    });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/internal/tools/zz-form-server/run');
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe('{"host":"example.org","port":443}');
    expect(location.search).toBe('?host=example.org');
  });
});
