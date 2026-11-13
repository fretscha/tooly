<script lang="ts">
  import type { ModeSpec } from '@tooly/tools/contract';
  import { m } from '../paraglide/messages.js';
  import { apiExample } from '../lib/apiExample.ts';
  import { url } from '../lib/config.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import CopyButton from './CopyButton.svelte';

  interface Props {
    toolSlug: string;
    mode: Pick<ModeSpec, 'id' | 'example' | 'binary' | 'api' | 'runsOn'>;
  }
  let { toolSlug, mode }: Props = $props();
  const env = getToolEnv();

  const visible = $derived(env.apiEnabled && mode.api !== false && (mode.runsOn !== 'server' || env.serverTools));
  // Built from the manifest example only; the origin is read when the page renders, never stored.
  const command = $derived(visible ? apiExample({ slug: toolSlug }, mode, location.origin) : '');
</script>

{#if visible}
  <details class="collapse-arrow border-base-300 bg-base-100 collapse border">
    <summary class="collapse-title text-sm font-medium">{m.ui_api_title({}, { locale: env.locale })}</summary>
    <div class="collapse-content flex min-w-0 flex-col gap-2 text-sm">
      <p class="text-base-content/80">{m.ui_api_intro({}, { locale: env.locale })}</p>
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium">{m.ui_api_example_label({}, { locale: env.locale })}</span>
        <CopyButton text={() => command} />
      </div>
      <pre class="bg-base-200 rounded-box overflow-x-auto p-3 text-xs"><code>{command}</code></pre>
      <a class="link link-primary w-fit" href={url('/api/docs')}>{m.ui_api_docs({}, { locale: env.locale })}</a>
    </div>
  </details>
{/if}
