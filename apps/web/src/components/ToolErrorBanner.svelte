<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { getToolEnv } from '../lib/toolContext.ts';

  interface Props {
    message?: string | undefined;
  }
  let { message }: Props = $props();
  const { locale } = getToolEnv();
</script>

<!-- Announced through the tool's live region (ToolFrame), so this is not a second live region. -->
{#if message}
  <div class="alert alert-error alert-soft items-start" data-testid="tool-error">
    <span><span class="font-semibold">{m.ui_error_title({}, { locale })}:</span> {message}</span>
  </div>
{/if}
