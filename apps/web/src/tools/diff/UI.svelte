<script lang="ts">
  import { diffSpec as spec } from '@tooly/tools/specs/diff';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import CheckboxField from '../../components/CheckboxField.svelte';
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
  import ChangeList, { type Part } from './ChangeList.svelte';

  type Granularity = 'line' | 'word' | 'char';
  interface TextResult {
    changes: Part[];
    added: number;
    removed: number;
    unified: string;
  }
  interface JsonChange {
    path: string;
    kind: 'added' | 'removed' | 'changed';
    before?: string;
    after?: string;
  }
  interface JsonResult {
    equal: boolean;
    changes: JsonChange[];
    truncated: boolean;
  }

  let { tool, initialMode, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(spec, initialMode, initialParams);
  const start = session.initial('text');

  let before = $state('');
  let after = $state('');
  let granularity = $state<Granularity>(
    start['granularity'] === 'word' || start['granularity'] === 'char' ? start['granularity'] : 'line',
  );
  let ignoreWhitespace = $state(start['ignoreWhitespace'] === true);

  const GRANULARITY_OPTIONS = $derived([
    { value: 'line' as const, label: m.diff_option_granularity_line({}, { locale }) },
    { value: 'word' as const, label: m.diff_option_granularity_word({}, { locale }) },
    { value: 'char' as const, label: m.diff_option_granularity_char({}, { locale }) },
  ]);

  // Runs in the worker (both modes are heavy), so a large input cannot freeze typing.
  const run = createToolRun((job: { mode: string; input: Record<string, unknown> }) =>
    runMode(spec, spec.modes.find((mode) => mode.id === job.mode) ?? session.modeSpec, job.input),
  );

  $effect(() => {
    const mode = session.mode;
    const input =
      mode === 'text'
        ? { before, after, granularity, ignoreWhitespace: ignoreWhitespace && granularity !== 'char' }
        : { before, after };
    session.sync(input);
    if (before === '' && after === '') run.reset();
    else run.schedule({ mode, input });
  });

  // A result of the other mode can still be held for a moment after a switch; the shape check ignores it.
  const textResult = $derived.by(() => {
    const output = run.output as Partial<TextResult> | undefined;
    return session.mode === 'text' && output && Array.isArray(output.changes) && output.unified !== undefined
      ? (output as TextResult)
      : undefined;
  });
  const jsonResult = $derived.by(() => {
    const output = run.output as Partial<JsonResult> | undefined;
    return session.mode === 'json' && output && typeof output.equal === 'boolean' ? (output as JsonResult) : undefined;
  });

  const banner = $derived(bannerErrorText(run.error, ['before', 'after', 'granularity', 'ignoreWhitespace'], locale));
  const summary = $derived.by(() => {
    if (run.stale) return undefined;
    if (textResult)
      return textResult.added + textResult.removed === 0
        ? m.diff_no_differences({}, { locale })
        : m.diff_summary({ added: String(textResult.added), removed: String(textResult.removed) }, { locale });
    if (jsonResult)
      return jsonResult.equal
        ? m.diff_no_differences({}, { locale })
        : m.diff_summary_json({ count: String(jsonResult.changes.length) }, { locale });
    return undefined;
  });
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
  const currentMode = $derived(spec.modes.find((mode) => mode.id === session.mode));
  const KIND_LABEL = $derived({
    added: m.diff_kind_added({}, { locale }),
    removed: m.diff_kind_removed({}, { locale }),
    changed: m.diff_kind_changed({}, { locale }),
  });
  const KIND_MARKER = { added: '+', removed: '-', changed: '~' } as const;
</script>

<ToolFrame
  slug="diff"
  {modes}
  mode={session.mode}
  onmodechange={(id: string) => {
    session.mode = id;
  }}
  status={banner ?? summary}
>
  {#if session.mode === 'text'}
    <div class="grid max-w-xl grid-cols-1 items-end gap-4 sm:grid-cols-2">
      <SelectField
        id="diff-granularity"
        label={m.diff_granularity({}, { locale })}
        bind:value={granularity}
        options={GRANULARITY_OPTIONS}
        error={fieldErrorText(run.error, 'granularity', locale)}
      />
      <!-- Whitespace cannot be ignored per character without flattening the text, so it is not offered there. -->
      {#if granularity !== 'char'}
        <CheckboxField
          id="diff-ignore-whitespace"
          label={m.diff_ignore_whitespace({}, { locale })}
          bind:checked={ignoreWhitespace}
        />
      {/if}
    </div>
  {/if}
  <div class="grid min-w-0 gap-4 md:grid-cols-2">
    <TextInput
      id="diff-before"
      label={m.diff_before({}, { locale })}
      bind:value={before}
      rows={12}
      showCount
      error={fieldErrorText(run.error, 'before', locale)}
    />
    <TextInput
      id="diff-after"
      label={m.diff_after({}, { locale })}
      bind:value={after}
      rows={12}
      showCount
      error={fieldErrorText(run.error, 'after', locale)}
    />
  </div>
  {#if run.pending}<p class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</p>{/if}
  <ToolErrorBanner message={banner} />

  {#if textResult}
    <p class="text-sm font-medium" data-testid="diff-summary">{summary}</p>
    {#if textResult.added + textResult.removed > 0}
      <ChangeList parts={textResult.changes} stale={run.stale} />
      <OutputPane
        id="diff-unified"
        label={m.diff_unified({}, { locale })}
        text={textResult.unified}
        rows={10}
        filename="tooly-diff.patch"
        stale={run.stale}
      />
    {/if}
  {:else if jsonResult}
    <p class="text-sm font-medium" data-testid="diff-summary">{summary}</p>
    {#if !jsonResult.equal}
      <div class="min-w-0 overflow-x-auto" class:opacity-60={run.stale} data-stale={run.stale}>
        <table class="table-sm table w-full" data-testid="json-changes">
          <thead>
            <tr>
              <th scope="col">{m.diff_json_path({}, { locale })}</th>
              <th scope="col">{m.diff_json_change({}, { locale })}</th>
              <th scope="col">{m.diff_before({}, { locale })}</th>
              <th scope="col">{m.diff_after({}, { locale })}</th>
            </tr>
          </thead>
          <tbody class="font-mono">
            {#each jsonResult.changes as change, index (index)}
              <tr
                class:bg-success={change.kind === 'added'}
                class:bg-error={change.kind === 'removed'}
                class:text-success-content={change.kind === 'added'}
                class:text-error-content={change.kind === 'removed'}
              >
                <td class="[overflow-wrap:anywhere]"
                  >{change.path === '' ? m.diff_root({}, { locale }) : change.path}</td
                >
                <td class="whitespace-nowrap"
                  ><span aria-hidden="true">{KIND_MARKER[change.kind]}</span> {KIND_LABEL[change.kind]}</td
                >
                <td class="[overflow-wrap:anywhere]">{change.before ?? ''}</td>
                <td class="[overflow-wrap:anywhere]">{change.after ?? ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if jsonResult.truncated}
        <p class="text-base-content/70 text-xs">{m.diff_json_truncated({}, { locale })}</p>
      {/if}
    {/if}
  {/if}
  {#if currentMode}<ApiExample toolSlug="diff" mode={currentMode} />{/if}
</ToolFrame>
