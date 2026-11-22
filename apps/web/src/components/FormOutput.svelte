<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import type { FormLabels, FormModel } from '../lib/formModel.ts';
  import { formatSize } from '../lib/formatSize.ts';
  import { svgDataUrl } from '../lib/svgDataUrl.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import DownloadButton from './DownloadButton.svelte';
  import OutputPane from './OutputPane.svelte';
  import ResultView from './ResultView.svelte';

  /**
   * The output of a form mode. Bytes are described and offered as a download with a fixed name, never rendered or
   * opened in the page; everything else is shown as text. The one exception is an SVG document (`image`), which is
   * shown through an <img> with a data: URL: an image never runs the scripts in an SVG, and its source stays visible
   * as text below it.
   */
  interface Props {
    slug: string;
    kind: FormModel['output'];
    /** The spec's names of the bytes field and its media type, for kind 'file'. */
    file?: FormModel['file'];
    output: unknown;
    stale: boolean;
    /** Whether the text output starts with long lines wrapped. */
    wrap?: boolean;
    /** The output field that holds a complete SVG document (ui.imageField). */
    image?: string | undefined;
    labels: FormLabels;
  }
  let { slug, kind, file: names, output, stale, wrap = true, image, labels }: Props = $props();
  const { locale } = getToolEnv();

  const record = $derived(
    typeof output === 'object' && output !== null && !Array.isArray(output)
      ? (output as Record<string, unknown>)
      : undefined,
  );
  const text = $derived(record && typeof record['text'] === 'string' ? record['text'] : '');
  // The fields binary.output names; anything else (a bad shape) falls back to the result view.
  const file = $derived.by(() => {
    if (kind !== 'file' || !record || !names) return undefined;
    const data = record[names.field];
    const mime = record[names.mimeField];
    if (!(data instanceof Uint8Array)) return undefined;
    return {
      field: names.field,
      data,
      mime: typeof mime === 'string' ? { field: names.mimeField, value: mime } : undefined,
    };
  });
  const svg = $derived.by(() => {
    const source = image !== undefined && record ? record[image] : undefined;
    return typeof source === 'string' && source !== '' ? source : undefined;
  });
</script>

{#if kind === 'text'}
  <OutputPane
    id="{slug}-output"
    label={labels.output('text')}
    text={output === undefined ? '' : text}
    filename="{slug}.txt"
    {stale}
    {wrap}
  />
{:else if output !== undefined}
  <section aria-labelledby="{slug}-output-title" class="flex min-w-0 flex-col gap-2">
    <h2 id="{slug}-output-title" class="text-sm font-medium">{m.ui_output({}, { locale })}</h2>
    {#if file}
      <div class="flex flex-col gap-2" class:opacity-60={stale} data-stale={stale}>
        {#if stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
        <dl class="grid w-fit grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt class="text-base-content/60">{labels.output(file.field)}</dt>
          <dd>{formatSize(file.data.byteLength, locale)}</dd>
          {#if file.mime}
            <dt class="text-base-content/60">{labels.output(file.mime.field)}</dt>
            <dd class="font-mono break-all">{file.mime.value}</dd>
          {/if}
        </dl>
        <DownloadButton
          class="btn btn-primary btn-sm w-fit"
          content={() => file.data}
          filename="{slug}.bin"
          disabled={stale}
        />
      </div>
    {:else}
      {#if svg !== undefined && image !== undefined}
        <div class="flex min-w-0 flex-col items-start gap-2" class:opacity-60={stale}>
          <img
            src={svgDataUrl(svg)}
            alt={labels.output(image)}
            class="bg-base-200 h-auto max-w-full rounded border border-base-300"
          />
          <DownloadButton
            class="btn btn-primary btn-sm w-fit"
            content={() => svg}
            filename="{slug}.svg"
            type="image/svg+xml"
            disabled={stale}
          />
        </div>
      {/if}
      <ResultView id="{slug}-result" value={output} label={labels.output} valueLabel={labels.value} {stale} />
    {/if}
  </section>
{/if}
