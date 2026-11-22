import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as download from '../lib/download.ts';
import type { FormLabels } from '../lib/formModel.ts';
import { toolContextEntries } from '../lib/toolContext.ts';
import FormOutput from './FormOutput.svelte';

const labels: FormLabels = {
  field: (name) => name,
  output: (name) => ({ svg: 'SVG source', dataUri: 'Data URI', text: 'Result' })[name] ?? name,
  option: (_field, value) => value,
  value: (_field, value) => value,
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="6" height="4"><rect width="6" height="4"/></svg>';

function show(output: unknown, extra: Record<string, unknown> = {}) {
  return render(FormOutput, {
    props: { slug: 'demo', kind: 'result', output, stale: false, labels, image: 'svg', ...extra },
    context: toolContextEntries({}),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FormOutput with an image field', () => {
  it('shows the field through one img with a data URL, labelled by the field', () => {
    const { container } = show({ svg: SVG, dataUri: 'data:image/svg+xml;base64,AAAA' });
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    const image = images[0] as HTMLImageElement;
    expect(image.getAttribute('src')?.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(atob(image.getAttribute('src')?.split(',')[1] ?? '')).toBe(SVG);
    expect(image.alt).toBe('SVG source');
  });

  it('keeps the source and the other field as text, and offers a download', () => {
    const { container } = show({ svg: SVG, dataUri: 'data:image/svg+xml;base64,AAAA' });
    expect(screen.getByText(SVG)).toBeTruthy();
    expect(screen.getByText('data:image/svg+xml;base64,AAAA')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy SVG source' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    expect(container.querySelector('svg, object, iframe')).toBeNull();
  });

  it('downloads <slug>.svg as image/svg+xml', async () => {
    const save = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
    show({ svg: SVG, dataUri: '' });
    await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(save).toHaveBeenCalledWith(SVG, 'demo.svg', 'image/svg+xml');
  });

  it('adds no script element and no live markup for an SVG that holds a script', () => {
    const hostile = '<svg xmlns="http://www.w3.org/2000/svg"><script>window.__ran = 1</script></svg>';
    const { container } = show({ svg: hostile, dataUri: '' });
    expect(document.querySelectorAll('script')).toHaveLength(0);
    expect(container.querySelector('script')).toBeNull();
    expect((window as unknown as { __ran?: number }).__ran).toBeUndefined();
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });

  it.each([[{ svg: '' }], [{}], [{ svg: 5 }]])('shows no image for %j', (output) => {
    const { container } = show(output);
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows no image before there is an output', () => {
    const { container } = show(undefined);
    expect(container.querySelector('img')).toBeNull();
  });

  it('dims a stale image and disables its download', () => {
    show({ svg: SVG }, { stale: true });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true);
  });
});

describe('FormOutput without an image field', () => {
  it('renders a result exactly as before: no img, no extra download', () => {
    const { container } = show({ svg: SVG }, { image: undefined });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  });
});
