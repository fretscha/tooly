<script lang="ts">
  import { codecSpec } from '@tooly/tools/specs/codec';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import OutputPane from '../../components/OutputPane.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { createToolSession } from '../../lib/toolSession.svelte.ts';
  import type { ToolUiProps } from '../types.ts';
  import { CODECS, codecLabel, isCodec, type Codec } from './codecs.ts';

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(codecSpec, initialMode, initialParams);

  const startCodec = session.initial(session.mode)['codec'];
  let codec = $state<Codec>(isCodec(startCodec) ? startCodec : 'base64');
  let text = $state('');

  const run = createToolRun((job: { mode: string; input: { codec: Codec; text: string } }) =>
    runMode(codecSpec, codecSpec.modes.find((mode) => mode.id === job.mode) ?? session.modeSpec, job.input),
  );

  $effect(() => {
    const input = { codec, text };
    session.sync(input);
    if (text === '') run.reset();
    else run.schedule({ mode: session.mode, input });
  });

  const outputText = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { text: unknown }).text) : '',
  );
  const banner = $derived(bannerErrorText(run.error, ['text', 'codec'], locale));
  const options = $derived(CODECS.map((value) => ({ value, label: codecLabel(value, locale) })));
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));

  function swap(): void {
    if (run.stale || outputText === '') return;
    const next = session.mode === 'encode' ? 'decode' : 'encode';
    text = outputText;
    session.mode = next;
  }
</script>

<ToolFrame
  slug="codec"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  status={banner}
>
  <div class="grid gap-4 sm:max-w-xs">
    <SelectField
      id="codec-codec"
      label={m.codec_codec({}, { locale })}
      bind:value={codec}
      {options}
      error={fieldErrorText(run.error, 'codec', locale)}
    />
  </div>
  <div class="grid min-w-0 gap-4 lg:grid-cols-2">
    <TextInput
      id="codec-text"
      label={session.mode === 'encode' ? m.codec_text({}, { locale }) : m.codec_encoded({}, { locale })}
      bind:value={text}
      showCount
      error={fieldErrorText(run.error, 'text', locale)}
    />
    <OutputPane
      id="codec-output"
      label={m.ui_output({}, { locale })}
      text={outputText}
      filename={session.mode === 'encode' ? 'encoded.txt' : 'decoded.txt'}
      stale={run.stale}
    />
  </div>
  <div class="flex flex-wrap items-center gap-3">
    <button type="button" class="btn btn-sm" disabled={run.stale || outputText === ''} onclick={swap}>
      {m.ui_swap({}, { locale })}
    </button>
    {#if run.pending}<span class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</span>{/if}
  </div>
  <ToolErrorBanner message={banner} />
  <ApiExample toolSlug="codec" mode={session.modeSpec} />
</ToolFrame>
