<script lang="ts">
  import { idTool } from '@tooly/tools/tools/id';
  import { onMount } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { bannerErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getAnnouncer, getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import GenerateForm from './GenerateForm.svelte';
  import IdList from './IdList.svelte';
  import InspectPanel from './InspectPanel.svelte';
  import { isKind, type GenerateFields } from './kinds.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  const announce = getAnnouncer();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(idTool, initialMode, initialParams);
  const generateMode = idTool.modes.find((mode) => mode.id === 'generate');

  const start = session.initial('generate');
  let fields = $state<GenerateFields>({
    kind: isKind(start['kind']) ? start['kind'] : 'uuid-v4',
    count: typeof start['count'] === 'number' ? start['count'] : 1,
    namespace: '',
    name: '',
  });
  let inspectId = $state('');

  const generateInput = $derived({
    kind: fields.kind,
    ...(fields.count === undefined || Number.isNaN(fields.count) ? {} : { count: fields.count }),
    ...(fields.kind === 'uuid-v5' ? { namespace: fields.namespace, name: fields.name } : {}),
  });

  // Generating is an explicit action (click, first load): new random ids on every keystroke would be noise.
  const generation = createToolRun((input: Record<string, unknown>) =>
    generateMode ? runMode(idTool, generateMode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );

  $effect(() => {
    session.sync(session.mode === 'generate' ? generateInput : { id: inspectId });
  });

  function idsOf(output: unknown): string[] {
    const ids = typeof output === 'object' && output !== null ? (output as { ids?: unknown }).ids : undefined;
    return Array.isArray(ids) ? ids.map(String) : [];
  }
  const ids = $derived(idsOf(generation.output));

  async function generate(): Promise<void> {
    await generation.now(generateInput);
    if (!generation.error) announce(m.id_generated({ count: String(ids.length) }, { locale }));
  }

  onMount(() => {
    if (session.mode === 'generate') void generate();
  });

  const banner = $derived(bannerErrorText(generation.error, ['kind', 'count', 'namespace', 'name'], locale));
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame
  slug="id"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
    if (id === 'generate' && generation.output === undefined) void generate();
  }}
  status={session.mode === 'generate' ? banner : undefined}
>
  {#if session.mode === 'generate'}
    <GenerateForm bind:fields error={generation.error} {banner} ongenerate={generate} />
    <IdList {ids} stale={generation.stale} />
    {#if generateMode}<ApiExample toolSlug="id" mode={generateMode} />{/if}
  {:else}
    <InspectPanel bind:value={inspectId} />
  {/if}
</ToolFrame>
