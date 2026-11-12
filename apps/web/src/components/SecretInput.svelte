<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { getToolEnv } from '../lib/toolContext.ts';
  import FieldError from './FieldError.svelte';

  /**
   * A key or secret. Hidden it is a password input; revealed it becomes a textarea so multi-line PEM keys stay
   * readable. The value only ever lives in the control's value property (bind:value), never in an attribute.
   */
  interface Props {
    id: string;
    label: string;
    value: string;
    hint?: string | undefined;
    error?: string | undefined;
  }
  let { id, label, value = $bindable(), hint, error }: Props = $props();
  const { locale } = getToolEnv();
  let revealed = $state(false);
  const describedBy = $derived([hint ? `${id}-hint` : '', `${id}-error`].filter(Boolean).join(' '));
</script>

<div class="flex flex-col gap-1">
  <div class="flex items-center justify-between gap-2">
    <label for={id} class="text-sm font-medium">{label}</label>
    <button
      type="button"
      class="btn btn-ghost btn-xs"
      aria-pressed={revealed}
      aria-controls={id}
      onclick={() => {
        revealed = !revealed;
      }}
    >
      {revealed ? m.ui_hide({ label }, { locale }) : m.ui_show({ label }, { locale })}
    </button>
  </div>
  {#if revealed}
    <textarea
      {id}
      class="textarea textarea-bordered w-full font-mono text-sm"
      class:textarea-error={error}
      rows="4"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      bind:value></textarea>
  {:else}
    <input
      {id}
      type="password"
      class="input input-bordered w-full font-mono text-sm"
      class:input-error={error}
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      bind:value
    />
  {/if}
  {#if hint}<p id="{id}-hint" class="text-base-content/70 text-xs">{hint}</p>{/if}
  <FieldError id="{id}-error" message={error} />
</div>
