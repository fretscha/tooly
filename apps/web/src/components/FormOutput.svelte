<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import type { FormLabels, FormModel } from '../lib/formModel.ts';
  import { formatSize } from '../lib/formatSize.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import DownloadButton from './DownloadButton.svelte';
  import OutputPane from './OutputPane.svelte';
  import ResultView from './ResultView.svelte';

  /**
   * The output of a form mode. Bytes are described and offered as a download with a fixed name, never rendered or
   * opened in the page; everything else is shown as text.
   */
  interface Props {
    slug: string;
    kind: FormModel['output'];
    output: unknown;
    stale: boolean;
    labels: FormLabels;
  }
  let { slug, kind, output, stale, labels }: Props = $props();
  const { locale } = getToolEnv();

  const record = $derived(
    typeof output === 'object' && output !== null && !Array.isArray(output)
      ? (output as Record<string, unknown>)
      : undefined,
  );
  const text = $derived(record && typeof record['text'] === 'string' ? record['text'] : '');
  // The byte field and its media type, whichever names the mode gives them.
  const file = $derived.by(() => {
    if (kind !== 'file' || !record) return undefined;
    const entries = Object.entries(record);
    const data = entries.find(([, value]) => value instanceof Uint8Array);
    const mime = entries.find(([, value]) => typeof value === 'string');
    return data ? { field: data[0], data: data[1] as Uint8Array, mime } : undefined;
  });
</script>

{#if kind === 'text'}
  <OutputPane
    id="{slug}-output"
    label={labels.output('text')}
    text={output === undefined ? '' : text}
    filename="{slug}.txt"
    {stale}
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
            <dt class="text-base-content/60">{labels.output(file.mime[0])}</dt>
            <dd class="font-mono break-all">{file.mime[1]}</dd>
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
      <ResultView id="{slug}-result" value={output} label={labels.output} {stale} />
    {/if}
  </section>
{/if}
