<script lang="ts">
  import { idTool } from '@tooly/tools/tools/id';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { failure } from '../../lib/runResult.ts';

  interface Props {
    value: string;
  }
  let { value = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const inspectMode = idTool.modes.find((mode) => mode.id === 'inspect');

  const run = createToolRun((id: string) =>
    inspectMode ? runMode(idTool, inspectMode, { id }) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (value.trim() === '') run.reset();
    else run.schedule(value.trim());
  });

  interface Inspected {
    kind: string;
    version?: number;
    timestamp?: string;
  }
  const result = $derived(run.output as Inspected | undefined);
  const banner = $derived(bannerErrorText(run.error, ['id'], locale));
</script>

<TextInput
  id="id-inspect"
  label={m.id_id({}, { locale })}
  bind:value
  rows={2}
  error={fieldErrorText(run.error, 'id', locale)}
/>
<ToolErrorBanner message={banner} />
{#if result}
  <dl class="grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm" class:opacity-60={run.stale}>
    <dt class="text-base-content/60">{m.id_type({}, { locale })}</dt>
    <dd class="font-mono">{result.kind}</dd>
    {#if result.kind === 'unknown'}
      <dd class="col-span-2">{m.id_unknown({}, { locale })}</dd>
    {:else}
      <dt class="text-base-content/60">{m.id_version({}, { locale })}</dt>
      <dd class="font-mono">{result.version ?? m.id_none({}, { locale })}</dd>
      <dt class="text-base-content/60">{m.id_timestamp({}, { locale })}</dt>
      <dd class="font-mono break-all">{result.timestamp ?? m.id_none({}, { locale })}</dd>
    {/if}
  </dl>
{/if}
{#if inspectMode}<ApiExample toolSlug="id" mode={inspectMode} />{/if}
