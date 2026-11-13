<script lang="ts">
  import type { FormField } from '../lib/formModel.ts';
  import type { PickedFile } from '../lib/pickedFile.ts';
  import CheckboxField from './CheckboxField.svelte';
  import FieldError from './FieldError.svelte';
  import FileDrop from './FileDrop.svelte';
  import NumberField from './NumberField.svelte';
  import SecretInput from './SecretInput.svelte';
  import SelectField from './SelectField.svelte';
  import TextInput from './TextInput.svelte';

  /** One field of a generic form, rendered with the shared control for its kind. */
  interface Props {
    id: string;
    field: FormField;
    label: string;
    optionLabel: (value: string) => string;
    value: unknown;
    error?: string | undefined;
  }
  let { id, field, label, optionLabel, value = $bindable(), error }: Props = $props();

  const asText = (): string => (typeof value === 'string' ? value : '');
  const selected = $derived(Array.isArray(value) ? (value as string[]) : []);
  // An optional choice without a default may stay unset, so it gets an empty first option.
  const options = $derived([
    ...(field.required || field.default !== undefined ? [] : [{ value: '', label: '—' }]),
    ...(field.options ?? []).map((option) => ({ value: option, label: optionLabel(option) })),
  ]);

  function toggle(option: string, checked: boolean): void {
    // Keep the order of the options, whatever order the boxes were ticked in.
    value = (field.options ?? []).filter((item) => (item === option ? checked : selected.includes(item)));
  }
</script>

{#if field.kind === 'text' || field.kind === 'textarea'}
  <TextInput
    {id}
    {label}
    bind:value={asText, (next: string) => (value = next)}
    multiline={field.kind === 'textarea'}
    showCount={field.kind === 'textarea'}
    maxlength={field.maxLength}
    {error}
  />
{:else if field.kind === 'secret'}
  <SecretInput {id} {label} bind:value={asText, (next: string) => (value = next)} {error} />
{:else if field.kind === 'number'}
  <div class="sm:max-w-xs">
    <NumberField
      {id}
      {label}
      bind:value={
        () => (typeof value === 'number' ? value : undefined),
        (next: number | undefined) => (value = typeof next === 'number' && !Number.isNaN(next) ? next : undefined)
      }
      min={field.min}
      max={field.max}
      step={field.integer ? 1 : 'any'}
      {error}
    />
  </div>
{:else if field.kind === 'boolean'}
  <CheckboxField {id} {label} bind:checked={() => value === true, (next: boolean) => (value = next)} {error} />
{:else if field.kind === 'select'}
  <div class="sm:max-w-xs">
    <SelectField {id} {label} bind:value={asText, (next: string) => (value = next)} {options} {error} />
  </div>
{:else if field.kind === 'multi-select'}
  <fieldset class="flex flex-col gap-2" aria-describedby="{id}-error">
    <legend class="mb-1 text-sm font-medium">{label}</legend>
    <div class="flex flex-wrap gap-x-4 gap-y-2">
      {#each field.options ?? [] as option, index (option)}
        <CheckboxField
          id="{id}-{index}"
          label={optionLabel(option)}
          checked={selected.includes(option)}
          onchange={(checked: boolean) => {
            toggle(option, checked);
          }}
        />
      {/each}
    </div>
    <FieldError id="{id}-error" message={error} />
  </fieldset>
{:else}
  <!-- The remaining kind: a file. -->
  <FileDrop
    {id}
    {label}
    maxBytes={field.maxLength ?? 0}
    {error}
    onfile={(file: PickedFile) => {
      value = file.data;
    }}
  />
{/if}
