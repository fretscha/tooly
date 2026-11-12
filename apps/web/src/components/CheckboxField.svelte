<script lang="ts">
  interface Props {
    id: string;
    label: string;
    checked: boolean;
    onchange?: ((checked: boolean) => void) | undefined;
  }
  let { id, label, checked = $bindable(), onchange }: Props = $props();
</script>

<label for={id} class="flex cursor-pointer items-center gap-2 text-sm">
  <input {id} type="checkbox" class="checkbox checkbox-sm" bind:checked onchange={() => onchange?.(checked)} />
  <span>{label}</span>
</label>
