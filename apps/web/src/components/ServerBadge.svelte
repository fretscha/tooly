<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    label: string;
    hint: string;
  }
  let { label, hint }: Props = $props();
</script>

<span class="badge badge-sm badge-outline badge-warning gap-1 whitespace-nowrap" title={hint}>
  <Icon name="server" class="size-3.5" />
  {label}
</span>
