<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { downloadFile } from '../lib/download.ts';
  import { getAnnouncer, getToolEnv } from '../lib/toolContext.ts';

  interface Props {
    content: () => Uint8Array | string;
    /** A fixed, safe name chosen by the tool (never derived from input). */
    filename: string;
    label?: string | undefined;
    disabled?: boolean;
    class?: string;
  }
  let { content, filename, label, disabled = false, class: className = 'btn btn-ghost btn-xs' }: Props = $props();
  const { locale } = getToolEnv();
  const announce = getAnnouncer();
</script>

<button
  type="button"
  class={className}
  {disabled}
  onclick={() => {
    downloadFile(content(), filename);
    announce(m.ui_download_started({}, { locale }));
  }}
>
  {label ?? m.ui_download({}, { locale })}
</button>
