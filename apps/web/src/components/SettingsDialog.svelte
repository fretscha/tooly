<script lang="ts">
  import { logWarning } from '../lib/log.ts';
  import { MAX_IMPORT_BYTES, exportSettings, importSettings, parseSettingsFile } from '../lib/settingsTransfer.ts';
  import Icon from './Icon.svelte';

  interface Labels {
    open: string;
    title: string;
    intro: string;
    export: string;
    import: string;
    importHint: string;
    importDone: string;
    importError: string;
    importTooLarge: string;
    importFailed: string;
    close: string;
  }
  let { labels }: { labels: Labels } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let status = $state<{ kind: 'success' | 'error'; text: string } | undefined>();

  function open(): void {
    status = undefined;
    dialog?.showModal();
  }

  function download(): void {
    const blob = new Blob([`${JSON.stringify(exportSettings(), null, 2)}\n`], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'tooly-settings.json';
    link.click();
    // Revoked later: some browsers start the download asynchronously after click().
    setTimeout(() => {
      URL.revokeObjectURL(href);
    }, 10_000);
  }

  async function onFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    // Checked before reading so a huge file is never loaded into memory.
    if (file.size > MAX_IMPORT_BYTES) {
      status = { kind: 'error', text: labels.importTooLarge };
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      logWarning('SettingsDialog', 'could not read the selected file', error);
      status = { kind: 'error', text: labels.importError };
      return;
    }
    const parsed = parseSettingsFile(text);
    if (!parsed.ok) {
      status = { kind: 'error', text: parsed.reason === 'too-large' ? labels.importTooLarge : labels.importError };
      return;
    }
    status = importSettings(parsed.settings)
      ? { kind: 'success', text: labels.importDone }
      : { kind: 'error', text: labels.importFailed };
  }
</script>

<button
  type="button"
  class="btn btn-ghost btn-sm btn-square"
  aria-label={labels.open}
  title={labels.open}
  onclick={open}
>
  <Icon name="sliders" />
</button>

<dialog bind:this={dialog} class="modal" aria-labelledby="settings-title">
  <div class="modal-box">
    <h2 id="settings-title" class="text-lg font-semibold">{labels.title}</h2>
    <p class="mt-2 text-sm text-base-content/80">{labels.intro}</p>

    <div class="mt-6 flex flex-col gap-4">
      <button type="button" class="btn btn-primary self-start" onclick={download}>{labels.export}</button>

      <div>
        <input
          bind:this={fileInput}
          id="settings-import"
          type="file"
          accept="application/json,.json"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          onchange={onFile}
        />
        <button type="button" class="btn" onclick={() => fileInput?.click()}>{labels.import}</button>
        <p class="mt-2 text-xs text-base-content/70">{labels.importHint}</p>
      </div>

      <div role="status" aria-live="polite">
        {#if status}
          <p class={status.kind === 'success' ? 'alert alert-success alert-soft' : 'alert alert-error alert-soft'}>
            {status.text}
          </p>
        {/if}
      </div>
    </div>

    <div class="modal-action">
      <button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}>{labels.close}</button>
    </div>
  </div>
</dialog>
