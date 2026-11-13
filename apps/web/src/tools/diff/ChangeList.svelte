<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import { getToolEnv } from '../../lib/toolContext.ts';

  export interface Part {
    kind: 'equal' | 'added' | 'removed';
    text: string;
  }
  interface Props {
    parts: readonly Part[];
    stale?: boolean;
  }
  let { parts, stale = false }: Props = $props();
  const { locale } = getToolEnv();

  // Each part is one DOM row; a char-by-char diff of two long texts can have tens of thousands of parts, which
  // would make typing in the inputs lag. The unified patch next to the list always has every change.
  const MAX_ROWS = 500;
  const shown = $derived(parts.slice(0, MAX_ROWS));
  const MARKERS = { equal: ' ', added: '+', removed: '-' } as const;
  const label = $derived({
    equal: m.diff_marker_equal({}, { locale }),
    added: m.diff_marker_added({}, { locale }),
    removed: m.diff_marker_removed({}, { locale }),
  });
</script>

<div class="flex min-w-0 flex-col gap-1" data-stale={stale}>
  <ul
    class="border-base-300 bg-base-200/50 max-h-[32rem] min-w-0 overflow-y-auto rounded-lg border font-mono text-sm"
    class:opacity-60={stale}
    aria-label={m.diff_changes_label({}, { locale })}
    data-testid="change-list"
  >
    {#each shown as part, index (index)}
      <li
        class="flex min-w-0 gap-2 px-2"
        class:bg-success={part.kind === 'added'}
        class:bg-error={part.kind === 'removed'}
        class:text-success-content={part.kind === 'added'}
        class:text-error-content={part.kind === 'removed'}
        data-kind={part.kind}
      >
        <span aria-hidden="true" class="shrink-0 select-none">{MARKERS[part.kind]}</span>
        <span class="sr-only">{label[part.kind]}:</span>
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">{part.text}</span>
      </li>
    {/each}
  </ul>
  {#if parts.length > MAX_ROWS}
    <p class="text-base-content/70 text-xs">
      {m.diff_rows_limited({ shown: String(MAX_ROWS), total: String(parts.length) }, { locale })}
    </p>
  {/if}
</div>
