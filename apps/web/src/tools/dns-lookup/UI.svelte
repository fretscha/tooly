<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import FieldError from '../../components/FieldError.svelte';
  import ServerBadge from '../../components/ServerBadge.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { readUrlState, writeUrlState } from '../../lib/urlState.ts';
  import type { ToolUiProps } from '../types.ts';
  import type { LookupOutput } from './lookup.ts';
  import ResultsTable from './ResultsTable.svelte';

  /**
   * Server-side tool: this UI works from the build-time metadata in `tool.serverModes` and never imports the
   * manifest (its DNS code pulls Unicode tables into the bundle). Validation happens on the server; its problem
   * responses are shown next to the fields. Lookups run on submit only.
   */
  let { tool, initialParams }: ToolUiProps = $props();
  const { locale } = getToolEnv();
  // svelte-ignore state_referenced_locally
  const meta = tool.serverModes.find((mode) => mode.id === 'lookup');
  const typeOptions = meta?.options['types'] ?? [];
  const defaultTypes = Array.isArray(meta?.defaults['types']) ? (meta.defaults['types'] as string[]) : ['A'];

  // svelte-ignore state_referenced_locally
  const fromUrl = meta ? readUrlState(meta, initialParams) : {};
  let name = $state(fromUrl['name']?.slice(0, 253) ?? '');
  const urlTypes = (fromUrl['types'] ?? '').split(',').filter((type) => typeOptions.includes(type));
  let types = $state<string[]>(urlTypes.length > 0 ? urlTypes : [...defaultTypes]);
  let typesMissing = $state(false);

  const run = createToolRun((input: { name: string; types: string[] }) =>
    meta ? runMode({ slug: tool.slug }, meta, input) : Promise.resolve(failure('internal', 'missing mode')),
  );

  $effect(() => {
    if (meta) writeUrlState(meta, { name, types: [...types] });
  });

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    typesMissing = types.length === 0;
    if (typesMissing) return;
    // Keep the order of the options, whatever order the boxes were ticked in.
    void run.now({ name: name.trim(), types: typeOptions.filter((type) => types.includes(type)) });
  }

  const output = $derived(run.output as LookupOutput | undefined);
  const nameError = $derived(fieldErrorText(run.error, 'name', locale));
  const typesError = $derived(
    typesMissing ? m.dns_types_required({}, { locale }) : fieldErrorText(run.error, 'types', locale),
  );
  const banner = $derived(bannerErrorText(run.error, ['name', 'types'], locale));
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="dns-lookup" {modes} mode="lookup" onmodechange={() => undefined} status={banner ?? typesError}>
  <div class="flex flex-wrap items-center gap-2 text-sm">
    <ServerBadge label={m.tool_runs_on_server({}, { locale })} hint={m.tool_runs_on_server_hint({}, { locale })} />
    <span class="text-base-content/70">{m.dns_server_note({}, { locale })}</span>
  </div>
  <form class="flex max-w-2xl flex-col gap-4" onsubmit={submit} novalidate>
    <div class="flex flex-col gap-1">
      <label for="dns-name" class="text-sm font-medium">{m.dns_name({}, { locale })}</label>
      <input
        id="dns-name"
        class="input input-bordered w-full font-mono"
        maxlength="253"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        bind:value={name}
        aria-invalid={nameError ? 'true' : undefined}
        aria-describedby="dns-name-error"
      />
      <FieldError id="dns-name-error" message={nameError} />
    </div>
    <fieldset class="flex flex-col gap-2" aria-describedby="dns-types-error">
      <legend class="mb-1 text-sm font-medium">{m.dns_types({}, { locale })}</legend>
      <div class="flex flex-wrap gap-x-4 gap-y-2">
        {#each typeOptions as type (type)}
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" class="checkbox checkbox-sm" value={type} bind:group={types} />
            <span class="font-mono">{type}</span>
          </label>
        {/each}
      </div>
      <FieldError id="dns-types-error" message={typesError} />
    </fieldset>
    <div class="flex items-center gap-3">
      <button type="submit" class="btn btn-primary" disabled={run.pending}>{m.dns_submit({}, { locale })}</button>
      {#if run.pending}<span class="loading loading-spinner loading-sm" aria-hidden="true"></span>{/if}
    </div>
  </form>
  <ToolErrorBanner message={banner} />
  {#if output}
    <ResultsTable {output} stale={run.stale} />
  {/if}
  {#if meta}<ApiExample toolSlug={tool.slug} mode={meta} />{/if}
</ToolFrame>
