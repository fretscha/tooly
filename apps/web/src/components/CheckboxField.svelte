<script lang="ts">
  import FieldError from './FieldError.svelte';

  interface Props {
    id: string;
    label: string;
    checked: boolean;
    error?: string | undefined;
    onchange?: ((checked: boolean) => void) | undefined;
  }
  let { id, label, checked = $bindable(), error, onchange }: Props = $props();
</script>

<div class="flex flex-col gap-1">
  <label for={id} class="flex cursor-pointer items-center gap-2 text-sm">
    <input
      {id}
      type="checkbox"
      class="checkbox checkbox-sm"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby="{id}-error"
      bind:checked
      onchange={() => onchange?.(checked)}
    />
    <span>{label}</span>
  </label>
  <FieldError id="{id}-error" message={error} />
</div>
