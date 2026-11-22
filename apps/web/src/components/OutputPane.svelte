<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { formatSize } from '../lib/formatSize.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import CopyButton from './CopyButton.svelte';
  import DownloadButton from './DownloadButton.svelte';

  /**
   * Read-only output in a native textarea: CodeMirror injects a <style> element into the document, which the
   * page's hash-based style-src blocks (see the task report). The textarea scrolls inside itself, so long or wide
   * output never widens the page.
   */
  interface Props {
    id: string;
    label: string;
    text: string;
    filename: string;
    stale?: boolean;
    rows?: number;
    /** Whether long lines start wrapped; the toggle changes it from there. */
    wrap?: boolean;
  }
  let { id, label, text, filename, stale = false, rows = 10, wrap: wrapAtStart = true }: Props = $props();
  const { locale } = getToolEnv();

  const RENDER_LIMIT = 2 * 1024 * 1024;
  const PREVIEW_LENGTH = 200 * 1024;

  // Read once on purpose: the hint sets where the pane starts, and the reader's toggle owns it afterwards.
  // svelte-ignore state_referenced_locally
  let wrap = $state(wrapAtStart);
  const truncated = $derived(text.length > RENDER_LIMIT);
  const shown = $derived(truncated ? text.slice(0, PREVIEW_LENGTH) : text);
</script>

<div class="flex min-w-0 flex-col gap-1" data-stale={stale}>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <label for={id} class="text-sm font-medium">{label}</label>
    <div
      class="flex flex-wrap items-center gap-1"
      role="toolbar"
      aria-label={label === '' ? m.ui_toolbar_label({}, { locale }) : `${m.ui_toolbar_label({}, { locale })}: ${label}`}
    >
      <CopyButton text={() => text} disabled={text === ''} />
      <DownloadButton content={() => text} {filename} disabled={text === ''} />
      <button
        type="button"
        class="btn btn-ghost btn-xs"
        aria-pressed={wrap}
        aria-controls={id}
        onclick={() => {
          wrap = !wrap;
        }}
      >
        {m.ui_wrap({}, { locale })}
      </button>
    </div>
  </div>
  {#if stale}
    <p class="text-warning text-xs" id="{id}-stale">{m.ui_stale({}, { locale })}</p>
  {/if}
  <textarea
    {id}
    readonly
    class="textarea textarea-bordered bg-base-200/50 max-h-[32rem] w-full resize-y overflow-auto font-mono text-sm"
    class:opacity-60={stale}
    {rows}
    wrap={wrap ? 'soft' : 'off'}
    spellcheck="false"
    autocomplete="off"
    aria-describedby={[stale ? `${id}-stale` : '', truncated ? `${id}-truncated` : ''].filter(Boolean).join(' ') ||
      undefined}
    value={shown}></textarea>
  {#if truncated}
    <p id="{id}-truncated" class="text-base-content/70 text-xs">
      {m.ui_output_truncated({ size: formatSize(text.length, locale) }, { locale })}
    </p>
  {/if}
</div>
