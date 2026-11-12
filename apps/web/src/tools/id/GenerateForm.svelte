<script lang="ts">
  import { m } from '../../paraglide/messages.js';
  import FieldError from '../../components/FieldError.svelte';
  import NumberField from '../../components/NumberField.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { fieldErrorText } from '../../lib/errorText.ts';
  import type { RunFailure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { KINDS, kindLabel, type GenerateFields } from './kinds.ts';

  interface Props {
    fields: GenerateFields;
    error: RunFailure | undefined;
    banner: string | undefined;
    ongenerate: () => void;
  }
  let { fields = $bindable(), error, banner, ongenerate }: Props = $props();
  const { locale } = getToolEnv();
  const options = KINDS.map((value) => ({ value, label: kindLabel(value) }));
  const namespaceError = $derived(fieldErrorText(error, 'namespace', locale));
  const nameError = $derived(fieldErrorText(error, 'name', locale));
</script>

<form
  novalidate
  class="grid gap-4 sm:grid-cols-2 lg:max-w-2xl"
  onsubmit={(event) => {
    event.preventDefault();
    ongenerate();
  }}
>
  <SelectField
    id="id-kind"
    label={m.id_kind({}, { locale })}
    bind:value={fields.kind}
    {options}
    error={fieldErrorText(error, 'kind', locale)}
  />
  <NumberField
    id="id-count"
    label={m.id_count({}, { locale })}
    bind:value={fields.count}
    min={1}
    max={1000}
    hint={m.id_count_hint({}, { locale })}
    error={fieldErrorText(error, 'count', locale)}
  />
  {#if fields.kind === 'uuid-v5'}
    <div class="flex flex-col gap-1">
      <label for="id-namespace" class="text-sm font-medium">{m.id_namespace({}, { locale })}</label>
      <input
        id="id-namespace"
        class="input input-bordered w-full font-mono text-sm"
        autocomplete="off"
        spellcheck="false"
        bind:value={fields.namespace}
        aria-invalid={namespaceError ? 'true' : undefined}
        aria-describedby="id-namespace-error"
      />
      <FieldError id="id-namespace-error" message={namespaceError} />
    </div>
    <div class="flex flex-col gap-1">
      <label for="id-name" class="text-sm font-medium">{m.id_name({}, { locale })}</label>
      <input
        id="id-name"
        class="input input-bordered w-full"
        autocomplete="off"
        spellcheck="false"
        bind:value={fields.name}
        aria-invalid={nameError ? 'true' : undefined}
        aria-describedby="id-name-error"
      />
      <FieldError id="id-name-error" message={nameError} />
    </div>
  {/if}
  <div class="sm:col-span-2">
    <button type="submit" class="btn btn-primary">{m.id_generate({}, { locale })}</button>
  </div>
</form>
<ToolErrorBanner message={banner} />
