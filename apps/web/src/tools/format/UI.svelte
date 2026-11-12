<script lang="ts">
  import { formatTool } from '@tooly/tools/tools/format';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import ConvertView from './ConvertView.svelte';
  import ValidateView from './ValidateView.svelte';
  import { isFormat, type ConvertFields, type Format } from './formats.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(formatTool, initialMode, initialParams);

  const start = session.initial('convert');
  let convert = $state<ConvertFields>({
    from: isFormat(start['from']) ? start['from'] : 'json',
    to: isFormat(start['to']) ? start['to'] : 'yaml',
    indent: typeof start['indent'] === 'number' ? start['indent'] : 2,
    text: '',
  });
  let validateFormat = $state<Format>(isFormat(start['from']) ? start['from'] : 'json');
  let status = $state<string | undefined>();

  $effect(() => {
    session.sync(
      session.mode === 'convert'
        ? { from: convert.from, to: convert.to, indent: convert.indent, text: convert.text }
        : { format: validateFormat, text: convert.text },
    );
  });

  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="format"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  {status}
>
  {#if session.mode === 'convert'}
    <ConvertView bind:fields={convert} bind:status />
  {:else}
    <ValidateView bind:format={validateFormat} bind:text={convert.text} bind:status />
  {/if}
</ToolFrame>
