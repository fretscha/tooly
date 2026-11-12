<script lang="ts">
  import { fileBase64Tool } from '@tooly/tools/tools/file-base64';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import DownloadButton from '../../components/DownloadButton.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { formatSize } from '../../lib/formatSize.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';

  /**
   * The decoded bytes are attacker-chosen: they are only described (size, declared media type, as text) and
   * offered as an octet-stream download with a fixed name, never rendered, previewed or opened in the page.
   */
  interface Props {
    text: string;
    status: string | undefined;
  }
  let { text = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = fileBase64Tool.modes.find((candidate) => candidate.id === 'decode');

  const run = createToolRun((value: string) =>
    mode ? runMode(fileBase64Tool, mode, { text: value }) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (text.trim() === '') run.reset();
    else run.schedule(text);
  });

  const decoded = $derived(run.output as { data: Uint8Array; mime: string } | undefined);
  const banner = $derived(bannerErrorText(run.error, ['text'], locale));
  $effect(() => {
    status = banner;
  });
</script>

<TextInput
  id="file-base64-text"
  label={m.file_base64_text({}, { locale })}
  bind:value={text}
  rows={8}
  showCount
  error={fieldErrorText(run.error, 'text', locale)}
/>
<ToolErrorBanner message={banner} />
{#if decoded}
  <section
    aria-labelledby="file-base64-decoded"
    class="flex flex-col gap-2"
    class:opacity-60={run.stale}
    data-stale={run.stale}
  >
    <h2 id="file-base64-decoded" class="text-sm font-medium">{m.file_base64_decoded_label({}, { locale })}</h2>
    {#if run.stale}<p class="text-warning text-xs">{m.ui_stale({}, { locale })}</p>{/if}
    <dl class="grid w-fit grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      <dt class="text-base-content/60">{m.file_base64_size({}, { locale })}</dt>
      <dd>{formatSize(decoded.data.byteLength, locale)}</dd>
      <dt class="text-base-content/60">{m.file_base64_media_type({}, { locale })}</dt>
      <dd class="font-mono break-all">{decoded.mime}</dd>
    </dl>
    <DownloadButton
      class="btn btn-primary btn-sm w-fit"
      content={() => decoded.data}
      filename="decoded.bin"
      label={m.file_base64_download({}, { locale })}
      disabled={run.stale}
    />
    <p class="text-base-content/70 text-xs">{m.file_base64_never_opened({}, { locale })}</p>
  </section>
{/if}
{#if mode}<ApiExample toolSlug="file-base64" {mode} />{/if}
