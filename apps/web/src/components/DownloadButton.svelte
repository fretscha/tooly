<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { downloadFile } from '../lib/download.ts';
  import { getAnnouncer, getToolEnv } from '../lib/toolContext.ts';

  interface Props {
    content: () => Uint8Array | string | Blob;
    /** A fixed, safe name chosen by the tool (never derived from input). */
    filename: string;
    /** The media type of the saved file; the default is application/octet-stream. */
    type?: string;
    label?: string | undefined;
    disabled?: boolean;
    class?: string;
  }
  let { content, filename, type, label, disabled = false, class: className = 'btn btn-ghost btn-xs' }: Props = $props();
  const { locale } = getToolEnv();
  const announce = getAnnouncer();
</script>

<button
  type="button"
  class={className}
  {disabled}
  onclick={() => {
    downloadFile(content(), filename, type);
    announce(m.ui_download_started({}, { locale }));
  }}
>
  {label ?? m.ui_download({}, { locale })}
</button>
