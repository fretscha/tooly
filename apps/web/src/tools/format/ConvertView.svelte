<script lang="ts">
  import { formatTool } from '@tooly/tools/tools/format';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import NumberField from '../../components/NumberField.svelte';
  import OutputPane from '../../components/OutputPane.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { FORMAT_OPTIONS, type ConvertFields } from './formats.ts';

  interface Props {
    fields: ConvertFields;
    status: string | undefined;
  }
  let { fields = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = formatTool.modes.find((candidate) => candidate.id === 'convert');

  // Runs in the worker: large documents can take long, and a run over 5 s is stopped there.
  const run = createToolRun((input: Record<string, unknown>) =>
    mode ? runMode(formatTool, mode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    const input = {
      from: fields.from,
      to: fields.to,
      text: fields.text,
      ...(fields.indent === undefined || Number.isNaN(fields.indent) ? {} : { indent: fields.indent }),
    };
    if (fields.text.trim() === '') run.reset();
    else run.schedule(input);
  });

  const output = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { text: unknown }).text) : '',
  );
  const banner = $derived(bannerErrorText(run.error, ['from', 'to', 'indent', 'text'], locale));
  $effect(() => {
    status = banner;
  });

  function swap(): void {
    if (run.stale || output === '') return;
    fields = { ...fields, from: fields.to, to: fields.from, text: output };
  }
</script>

<div class="grid max-w-2xl grid-cols-2 gap-4 sm:grid-cols-3">
  <SelectField
    id="format-from"
    label={m.format_from({}, { locale })}
    bind:value={fields.from}
    options={FORMAT_OPTIONS}
    error={fieldErrorText(run.error, 'from', locale)}
  />
  <SelectField
    id="format-to"
    label={m.format_to({}, { locale })}
    bind:value={fields.to}
    options={FORMAT_OPTIONS}
    error={fieldErrorText(run.error, 'to', locale)}
  />
  <NumberField
    id="format-indent"
    label={m.format_indent({}, { locale })}
    bind:value={fields.indent}
    min={0}
    max={8}
    hint={m.format_indent_hint({}, { locale })}
    error={fieldErrorText(run.error, 'indent', locale)}
  />
</div>
<div class="grid min-w-0 gap-4 lg:grid-cols-2">
  <TextInput
    id="format-input"
    label={m.ui_input({}, { locale })}
    bind:value={fields.text}
    rows={14}
    showCount
    error={fieldErrorText(run.error, 'text', locale)}
  />
  <OutputPane
    id="format-output"
    label={m.ui_output({}, { locale })}
    text={output}
    rows={14}
    filename={fields.to === 'json' ? 'tooly-output.json' : 'tooly-output.yaml'}
    stale={run.stale}
  />
</div>
<div class="flex flex-wrap items-center gap-3">
  <button type="button" class="btn btn-sm" disabled={run.stale || output === ''} onclick={swap}>
    {m.ui_swap({}, { locale })}
  </button>
  {#if run.pending}<span class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</span>{/if}
</div>
<ToolErrorBanner message={banner} />
{#if mode}<ApiExample toolSlug="format" {mode} />{/if}
