<script lang="ts">
  import { fileBase64Spec } from '@tooly/tools/specs/file-base64';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import CheckboxField from '../../components/CheckboxField.svelte';
  import FileDrop from '../../components/FileDrop.svelte';
  import type { PickedFile } from '../../lib/pickedFile.ts';
  import OutputPane from '../../components/OutputPane.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText } from '../../lib/errorText.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';

  // The manifest refuses larger files too; checking here avoids reading them at all.
  const MAX_FILE_BYTES = 1_048_576;

  interface Props {
    dataUri: boolean;
    status: string | undefined;
  }
  let { dataUri = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = fileBase64Spec.modes.find((candidate) => candidate.id === 'encode');

  let file = $state.raw<PickedFile | undefined>();
  const run = createToolRun((input: Record<string, unknown>) =>
    mode ? runMode(fileBase64Spec, mode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );
  $effect(() => {
    if (!file) return;
    run.schedule({ data: file.data, dataUri, ...(file.type === '' ? {} : { mime: file.type }) });
  });

  const output = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { text: unknown }).text) : '',
  );
  const banner = $derived(bannerErrorText(run.error, [], locale));
  $effect(() => {
    status = banner;
  });
</script>

<FileDrop
  id="file-base64-file"
  label={m.file_base64_file({}, { locale })}
  maxBytes={MAX_FILE_BYTES}
  onfile={(picked: PickedFile) => {
    file = picked;
  }}
/>
<CheckboxField id="file-base64-data-uri" label={m.file_base64_data_uri({}, { locale })} bind:checked={dataUri} />
<ToolErrorBanner message={banner} />
<OutputPane
  id="file-base64-output"
  label={m.ui_output({}, { locale })}
  text={output}
  filename="base64.txt"
  stale={run.stale}
/>
{#if mode}<ApiExample toolSlug="file-base64" {mode} />{/if}
