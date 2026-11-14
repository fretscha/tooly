<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import NumberField from '../../components/NumberField.svelte';
  import SecretInput from '../../components/SecretInput.svelte';
  import SelectField from '../../components/SelectField.svelte';
  import { fieldErrorText } from '../../lib/errorText.ts';
  import type { RunFailure } from '../../lib/runResult.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { OtpParams } from './params.ts';

  /** The fields both views share, so switching tabs keeps the secret and the settings. */
  interface Props {
    idPrefix: string;
    params: OtpParams;
    error: RunFailure | undefined;
    /** Placed under the secret field (the "New secret" button of the generate view). */
    secretAction?: Snippet;
  }
  let { idPrefix, params = $bindable(), error, secretAction }: Props = $props();
  const { locale } = getToolEnv();

  // Algorithm names and digit counts are the same in every language.
  const algorithms = [
    { value: 'sha1', label: 'SHA-1' },
    { value: 'sha256', label: 'SHA-256' },
    { value: 'sha512', label: 'SHA-512' },
  ] as const;
  const digits = [
    { value: '6', label: '6' },
    { value: '7', label: '7' },
    { value: '8', label: '8' },
  ] as const;
</script>

<SecretInput
  id="{idPrefix}-secret"
  label={m.otp_secret({}, { locale })}
  bind:value={params.secret}
  hint={m.otp_secret_hint({}, { locale })}
  error={fieldErrorText(error, 'secret', locale)}
/>
{@render secretAction?.()}
<div class="grid min-w-0 gap-4 sm:grid-cols-3">
  <SelectField
    id="{idPrefix}-algorithm"
    label={m.otp_algorithm({}, { locale })}
    bind:value={params.algorithm}
    options={algorithms}
    error={fieldErrorText(error, 'algorithm', locale)}
  />
  <SelectField
    id="{idPrefix}-digits"
    label={m.otp_digits({}, { locale })}
    bind:value={params.digits}
    options={digits}
    error={fieldErrorText(error, 'digits', locale)}
  />
  <NumberField
    id="{idPrefix}-period"
    label={m.otp_period({}, { locale })}
    bind:value={params.period}
    min={1}
    max={300}
    error={fieldErrorText(error, 'period', locale)}
  />
</div>
