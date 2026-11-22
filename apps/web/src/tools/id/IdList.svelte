<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import CopyButton from '../../components/CopyButton.svelte';
  import DownloadButton from '../../components/DownloadButton.svelte';
  import { getToolEnv } from '../../lib/toolContext.ts';

  interface Props {
    ids: string[];
    stale: boolean;
  }
  let { ids, stale }: Props = $props();
  const { locale } = getToolEnv();
</script>

<div class="flex min-w-0 flex-col gap-2" data-stale={stale}>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 id="id-list-label" class="text-sm font-medium">{m.id_ids({}, { locale })}</h2>
    <div
      class="flex gap-1"
      role="toolbar"
      aria-label="{m.ui_toolbar_label({}, { locale })}: {m.id_ids({}, { locale })}"
    >
      <CopyButton text={() => ids.join('\n')} disabled={ids.length === 0} />
      <DownloadButton content={() => `${ids.join('\n')}\n`} filename="ids.txt" disabled={ids.length === 0} />
    </div>
  </div>
  {#if stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
  <ul
    aria-labelledby="id-list-label"
    class="bg-base-200/50 rounded-box max-h-96 min-h-12 overflow-auto p-3 font-mono text-sm break-all"
    class:opacity-60={stale}
  >
    {#each ids as id, index (index)}<li>{id}</li>{/each}
  </ul>
</div>
