<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { bannerErrorText, fieldErrorText } from '../lib/errorText.ts';
  import { formLabels, type FormModel } from '../lib/formModel.ts';
  import {
    formInput,
    initialValues,
    isIncomplete,
    syncableValues,
    type FormSetup,
    type FormValues,
  } from '../lib/formSetup.ts';
  import { runMode } from '../lib/runMode.ts';
  import { getToolEnv } from '../lib/toolContext.ts';
  import { createToolRun } from '../lib/toolRun.svelte.ts';
  import { createToolSession } from '../lib/toolSession.svelte.ts';
  import type { ToolUiMeta } from '../tools/types.ts';
  import ApiExample from './ApiExample.svelte';
  import FormFieldControl from './FormFieldControl.svelte';
  import FormOutput from './FormOutput.svelte';
  import ServerBadge from './ServerBadge.svelte';
  import ToolErrorBanner from './ToolErrorBanner.svelte';
  import ToolFrame from './ToolFrame.svelte';

  interface Props {
    tool: ToolUiMeta;
    setup: FormSetup;
    initialMode: string | undefined;
    initialParams: URLSearchParams;
  }
  let { tool, setup, initialMode, initialParams }: Props = $props();
  const { locale } = getToolEnv();
  // The session reads the URL and storage once, when the UI mounts; the setup and labels never change after that.
  // svelte-ignore state_referenced_locally
  const session = createToolSession(setup.tool, initialMode, initialParams);
  // svelte-ignore state_referenced_locally
  const labels = formLabels(tool.slug, tool.labels);
  // svelte-ignore state_referenced_locally
  const forms = setup.forms;

  // Each mode keeps its own values, so switching tabs and back restores what was entered.
  const values = $state<Record<string, FormValues>>(
    Object.fromEntries(Object.entries(forms).map(([id, form]) => [id, initialValues(form, session.initial(id))])),
  );

  const form = $derived(forms[session.mode] as FormModel);

  /** Plain copies of the active mode's values; reading every field (and array item) also tracks them. */
  function current(): FormValues {
    const source = values[session.mode] ?? {};
    return Object.fromEntries(
      form.fields.map((field) => {
        const value = source[field.name];
        return [field.name, Array.isArray(value) ? [...(value as unknown[])] : value];
      }),
    );
  }

  const run = createToolRun((job: { mode: string; input: FormValues }) =>
    runMode(setup.tool, setup.tool.modes.find((mode) => mode.id === job.mode) ?? session.modeSpec, job.input),
  );

  $effect(() => {
    const entered = current();
    session.sync(syncableValues(form, entered));
    if (form.run !== 'live') return;
    if (isIncomplete(form, entered)) run.reset();
    else run.schedule({ mode: session.mode, input: formInput(form, entered) });
  });

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (form.run === 'submit') void run.now({ mode: session.mode, input: formInput(form, current()) });
  }

  function changeMode(id: string): void {
    session.mode = id;
    run.reset();
  }

  function setValue(name: string, value: unknown): void {
    const target = values[session.mode];
    if (target) target[name] = value;
  }

  const banner = $derived(
    bannerErrorText(
      run.error,
      form.fields.map((field) => field.name),
      locale,
    ),
  );
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug={tool.slug} {modes} mode={session.mode} onmodechange={changeMode} status={banner}>
  {#if session.modeSpec.runsOn === 'server'}
    <div class="text-sm">
      <ServerBadge label={m.tool_runs_on_server({}, { locale })} hint={m.tool_runs_on_server_hint({}, { locale })} />
    </div>
  {/if}
  <form class="flex max-w-3xl flex-col gap-4" onsubmit={submit} novalidate>
    {#key session.mode}
      {#each form.fields as field (field.name)}
        <FormFieldControl
          id="{tool.slug}-field-{field.name}"
          {field}
          label={labels.field(field.name)}
          optionLabel={(option: string) => labels.option(field.name, option)}
          bind:value={
            () => values[session.mode]?.[field.name],
            (next: unknown) => {
              setValue(field.name, next);
            }
          }
          error={fieldErrorText(run.error, field.name, locale)}
        />
      {/each}
    {/key}
    {#if form.run === 'submit'}
      <div class="flex items-center gap-3">
        <button type="submit" class="btn btn-primary" disabled={run.pending}>{m.ui_run({}, { locale })}</button>
        {#if run.pending}<span class="loading loading-spinner loading-sm" aria-hidden="true"></span>{/if}
      </div>
    {/if}
  </form>
  {#if run.pending && form.run === 'live'}
    <span class="text-base-content/60 text-sm">{m.ui_working({}, { locale })}</span>
  {/if}
  <ToolErrorBanner message={banner} />
  <FormOutput
    slug={tool.slug}
    kind={form.output}
    file={form.file}
    output={run.output}
    stale={run.stale}
    wrap={form.wrapOutput}
    image={form.imageField}
    {labels}
  />
  <ApiExample toolSlug={tool.slug} mode={session.modeSpec} />
</ToolFrame>
