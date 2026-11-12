<script lang="ts" generics="T extends string">
  import FieldError from './FieldError.svelte';

  interface Props {
    id: string;
    label: string;
    value: T;
    options: ReadonlyArray<{ value: T; label: string }>;
    error?: string | undefined;
    onchange?: ((value: T) => void) | undefined;
  }
  let { id, label, value = $bindable(), options, error, onchange }: Props = $props();
</script>

<div class="flex min-w-0 flex-col gap-1">
  <label for={id} class="text-sm font-medium">{label}</label>
  <select
    {id}
    class="select select-bordered w-full"
    class:select-error={error}
    aria-invalid={error ? 'true' : undefined}
    aria-describedby="{id}-error"
    bind:value
    onchange={() => onchange?.(value)}
  >
    {#each options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
  <FieldError id="{id}-error" message={error} />
</div>
