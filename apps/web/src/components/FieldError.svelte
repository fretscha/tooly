<script lang="ts">
  interface Props {
    /** Referenced by the control's aria-describedby. */
    id: string;
    message?: string | undefined;
  }
  let { id, message }: Props = $props();
</script>

<!-- Always in the DOM so aria-describedby never points at a missing id; empty when there is no error. -->
<p {id} class="text-error min-h-0 text-sm empty:hidden">{message ?? ''}</p>
