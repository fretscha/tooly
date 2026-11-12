<script lang="ts">
  import { formatTool } from '@tooly/tools/tools/format';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { FORMAT_OPTIONS, type Format } from './formats.ts';

  interface Props {
    format: Format;
    text: string;
    status: string | undefined;
  }
  let { format = $bindable(), text = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = formatTool.modes.find((candidate) => candidate.id === 'validate');

  const run = createToolRun((input: { format: Format; text: string }) =>
    mode ? runMode(formatTool, mode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (text.trim() === '') run.reset();
    else run.schedule({ format, text });
  });

  interface Validation {
    valid: boolean;
    errors: Array<{ message: string; line?: number; column?: number }>;
  }
  const result = $derived(run.output as Validation | undefined);
  const label = $derived(format.toUpperCase());
  const banner = $derived(bannerErrorText(run.error, ['format', 'text'], locale));
  $effect(() => {
    status =
      banner ??
      (result && !run.stale
        ? result.valid
          ? m.format_valid({ format: label }, { locale })
          : m.format_invalid({ format: label }, { locale })
        : undefined);
  });
</script>

<div class="max-w-xs">
  <SelectField
    id="format-validate-format"
    label={m.format_format({}, { locale })}
    bind:value={format}
    options={FORMAT_OPTIONS}
    error={fieldErrorText(run.error, 'format', locale)}
  />
</div>
<TextInput
  id="format-validate-input"
  label={m.ui_input({}, { locale })}
  bind:value={text}
  rows={14}
  showCount
  error={fieldErrorText(run.error, 'text', locale)}
/>
{#if run.pending}<p class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</p>{/if}
<ToolErrorBanner message={banner} />
{#if result}
  <div class="flex flex-col gap-2" class:opacity-60={run.stale} data-stale={run.stale}>
    <p data-testid="validation-result" class="badge badge-soft {result.valid ? 'badge-success' : 'badge-error'}">
      {result.valid ? m.format_valid({ format: label }, { locale }) : m.format_invalid({ format: label }, { locale })}
    </p>
    {#if result.errors.length > 0}
      <ul aria-label={m.format_problems_label({}, { locale })} class="list-disc pl-5 text-sm break-words">
        {#each result.errors as problem, index (index)}
          <li>
            {problem.line === undefined
              ? problem.message
              : m.format_problem(
                  { line: String(problem.line), column: String(problem.column ?? 1), message: problem.message },
                  { locale },
                )}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
{#if mode}<ApiExample toolSlug="format" {mode} />{/if}
