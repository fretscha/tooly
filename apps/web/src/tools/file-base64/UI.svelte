<script lang="ts">
  import { fileBase64Tool } from '@tooly/tools/tools/file-base64';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import DecodeView from './DecodeView.svelte';
  import EncodeView from './EncodeView.svelte';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(fileBase64Tool, initialMode, initialParams);

  let dataUri = $state(session.initial('encode')['dataUri'] === true);
  let text = $state('');
  let status = $state<string | undefined>();

  // Only persistFields reach storage; the file and the text are never part of the synced input.
  $effect(() => {
    session.sync(session.mode === 'encode' ? { dataUri } : {});
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="file-base64"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  {status}
>
  {#if session.mode === 'encode'}
    <EncodeView bind:dataUri bind:status />
  {:else}
    <DecodeView bind:text bind:status />
  {/if}
</ToolFrame>
