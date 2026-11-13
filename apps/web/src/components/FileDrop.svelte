<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { formatSize } from '../lib/formatSize.ts';
  import { logWarning } from '../lib/log.ts';
  import type { PickedFile } from '../lib/pickedFile.ts';
  import { getAnnouncer, getToolEnv } from '../lib/toolContext.ts';
  import FieldError from './FieldError.svelte';

  /**
   * A labelled file input that also accepts a drop on the surrounding zone. The input stays a real, focusable
   * control, so the keyboard path is the browser's own file picker. Oversized files are refused from their
   * reported size, before any byte is read.
   */
  interface Props {
    id: string;
    label: string;
    maxBytes: number;
    /** An error about the chosen file from the tool's run, shown when the drop zone has none of its own. */
    error?: string | undefined;
    onfile: (file: PickedFile) => void;
  }
  let { id, label, maxBytes, error: toolError, onfile }: Props = $props();
  const { locale } = getToolEnv();
  const announce = getAnnouncer();

  let error = $state('');
  let selected = $state<{ name: string; size: number } | undefined>();
  let dragging = $state(false);

  async function take(file: File | undefined): Promise<void> {
    if (!file) return;
    error = '';
    if (file.size > maxBytes) {
      selected = undefined;
      error = m.ui_file_too_large({ limit: formatSize(maxBytes, locale) }, { locale });
      announce(error);
      return;
    }
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      selected = { name: file.name, size: file.size };
      onfile({ name: file.name, type: file.type, size: file.size, data });
    } catch (readError) {
      logWarning('FileDrop', 'reading the file failed', readError);
      error = m.ui_file_read_failed({}, { locale });
      announce(error);
    }
  }
</script>

<div
  data-dropzone
  class="border-base-300 rounded-box flex flex-col gap-2 border-2 border-dashed p-4"
  class:border-primary={dragging}
  class:bg-base-200={dragging}
  role="group"
  aria-labelledby="{id}-label"
  ondragover={(event) => {
    event.preventDefault();
    dragging = true;
  }}
  ondragleave={() => {
    dragging = false;
  }}
  ondrop={(event) => {
    event.preventDefault();
    dragging = false;
    void take(event.dataTransfer?.files[0]);
  }}
>
  <label for={id} id="{id}-label" class="flex flex-col gap-0.5">
    <span class="text-sm font-medium">{label}</span>
    <span class="text-base-content/70 text-xs">{m.ui_file_drop({}, { locale })}</span>
  </label>
  <input
    {id}
    type="file"
    class="file-input file-input-bordered w-full max-w-full"
    aria-describedby="{id}-hint {id}-error"
    aria-invalid={error || toolError ? 'true' : undefined}
    onchange={(event) => {
      void take(event.currentTarget.files?.[0]);
    }}
  />
  <p id="{id}-hint" class="text-base-content/70 text-xs">
    {m.ui_file_limit({ limit: formatSize(maxBytes, locale) }, { locale })}
  </p>
  {#if selected}
    <p class="text-sm break-all">
      {m.ui_file_selected({ name: selected.name, size: formatSize(selected.size, locale) }, { locale })}
    </p>
  {/if}
  <FieldError id="{id}-error" message={error || toolError} />
</div>
