<script lang="ts">
  import FieldError from './FieldError.svelte';

  interface Props {
    id: string;
    label: string;
    /** undefined while the field is empty. */
    value: number | undefined;
    min?: number | undefined;
    max?: number | undefined;
    /** 'any' for fields that accept fractions. */
    step?: number | 'any';
    hint?: string | undefined;
    error?: string | undefined;
  }
  let { id, label, value = $bindable(), min, max, step = 1, hint, error }: Props = $props();
  const describedBy = $derived([hint ? `${id}-hint` : '', `${id}-error`].filter(Boolean).join(' '));
</script>

<div class="flex min-w-0 flex-col gap-1">
  <label for={id} class="text-sm font-medium">{label}</label>
  <input
    {id}
    type="number"
    inputmode="numeric"
    class="input input-bordered w-full"
    class:input-error={error}
    {min}
    {max}
    {step}
    aria-invalid={error ? 'true' : undefined}
    aria-describedby={describedBy}
    bind:value
  />
  {#if hint}<p id="{id}-hint" class="text-base-content/70 text-xs">{hint}</p>{/if}
  <FieldError id="{id}-error" message={error} />
</div>
