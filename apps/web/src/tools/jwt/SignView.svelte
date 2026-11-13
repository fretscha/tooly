<script lang="ts">
  import { jwtSpec } from '@tooly/tools/specs/jwt';
  import { m } from '../../paraglide/messages.js';
  import ApiExample from '../../components/ApiExample.svelte';
  import OutputPane from '../../components/OutputPane.svelte';
  import SecretInput from '../../components/SecretInput.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import TextInput from '../../components/TextInput.svelte';
  import ToolErrorBanner from '../../components/ToolErrorBanner.svelte';
  import { bannerErrorText, fieldErrorText } from '../../lib/errorText.ts';
  import { fieldOptions, fieldSchemas } from '../../lib/modeFields.ts';
  import { runMode } from '../../lib/runMode.ts';
  import { failure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import { createToolRun } from '../../lib/toolRun.svelte.ts';
  import { parseObject } from './claims.ts';

  interface SignFields {
    payload: string;
    header: string;
    alg: string;
    key: string;
  }
  interface Props {
    fields: SignFields;
    status: string | undefined;
  }
  let { fields = $bindable(), status = $bindable() }: Props = $props();
  const { locale } = getToolEnv();
  const mode = jwtSpec.modes.find((candidate) => candidate.id === 'sign');
  const algOptions = (mode ? (fieldOptions(fieldSchemas(mode.input)['alg'] ?? mode.input) ?? []) : []).map((value) => ({
    value,
    label: value,
  }));

  // Signing runs in the worker, in memory only (a secret mode: no URL, no storage, example-only API text).
  const run = createToolRun((input: Record<string, unknown>) =>
    mode ? runMode(jwtSpec, mode, input) : Promise.resolve(failure('internal', 'missing mode')),
  );

  const payload = $derived(parseObject(fields.payload));
  const header = $derived(fields.header.trim() === '' ? undefined : parseObject(fields.header));
  const notObject = $derived(m.jwt_not_json_object({}, { locale }));
  const payloadError = $derived(payload === undefined ? notObject : fieldErrorText(run.error, 'payload', locale));
  const headerError = $derived(
    fields.header.trim() !== '' && header === undefined ? notObject : fieldErrorText(run.error, 'header', locale),
  );

  $effect(() => {
    const ready = payload !== undefined && fields.key !== '' && (fields.header.trim() === '' || header !== undefined);
    if (!ready) {
      run.reset();
      return;
    }
    run.schedule({ payload, key: fields.key, alg: fields.alg, ...(header ? { header } : {}) });
  });

  const token = $derived(
    typeof run.output === 'object' && run.output !== null ? String((run.output as { token: unknown }).token) : '',
  );
  const banner = $derived(bannerErrorText(run.error, ['payload', 'header', 'key', 'alg'], locale));
  $effect(() => {
    status = banner;
  });
</script>

<div class="grid min-w-0 gap-4 lg:grid-cols-2">
  <div class="flex min-w-0 flex-col gap-4">
    <TextInput
      id="jwt-sign-payload"
      label={m.jwt_payload_json({}, { locale })}
      bind:value={fields.payload}
      rows={6}
      error={payloadError}
    />
    <SelectField
      id="jwt-sign-alg"
      label={m.jwt_alg({}, { locale })}
      bind:value={fields.alg}
      options={algOptions}
      error={fieldErrorText(run.error, 'alg', locale)}
    />
    <SecretInput
      id="jwt-sign-key"
      label={m.jwt_key({}, { locale })}
      bind:value={fields.key}
      hint={m.jwt_key_hint({}, { locale })}
      error={fieldErrorText(run.error, 'key', locale)}
    />
    <TextInput
      id="jwt-sign-header"
      label={m.jwt_extra_header({}, { locale })}
      bind:value={fields.header}
      rows={3}
      error={headerError}
    />
  </div>
  <OutputPane
    id="jwt-sign-output"
    label={m.jwt_signed_token({}, { locale })}
    text={token}
    filename="token.txt"
    stale={run.stale}
  />
</div>
<ToolErrorBanner message={banner} />
{#if mode}<ApiExample toolSlug="jwt" {mode} />{/if}
