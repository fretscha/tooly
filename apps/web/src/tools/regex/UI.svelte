<script lang="ts">
  import { REGEX_FLAG_IDS, regexSpec } from '@tooly/tools/specs/regex';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import SheetView from './SheetView.svelte';
  import TestView from './TestView.svelte';
  import type { SheetEntry } from './SheetView.svelte';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(regexSpec, initialMode, initialParams);

  const start = session.initial('test')['flags'];
  // Kept here, not in the views, so the tabs do not lose what was typed.
  let pattern = $state('');
  let text = $state('');
  let flags = $state<string[]>(
    Array.isArray(start) ? REGEX_FLAG_IDS.filter((flag) => (start as unknown[]).includes(flag)) : [],
  );
  let entries = $state.raw<SheetEntry[] | undefined>();

  // Only the flags are urlFields and persistFields: the pattern and the text may be long or private.
  $effect(() => {
    session.sync(session.mode === 'test' ? { flags } : {});
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="regex"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
>
  {#if session.mode === 'cheat-sheet'}
    <SheetView bind:entries />
  {:else}
    <TestView bind:pattern bind:text bind:flags />
  {/if}
</ToolFrame>
