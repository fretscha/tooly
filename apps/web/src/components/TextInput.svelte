<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { getToolEnv } from '../lib/toolContext.ts';
  import FieldError from './FieldError.svelte';

  interface Props {
    id: string;
    label: string;
    value: string;
    rows?: number;
    /** false renders a single-line input, for short values such as a name or a separator. */
    multiline?: boolean;
    hint?: string | undefined;
    error?: string | undefined;
    showCount?: boolean;
    placeholder?: string | undefined;
    maxlength?: number | undefined;
    oninput?: ((value: string) => void) | undefined;
  }
  let {
    id,
    label,
    value = $bindable(),
    rows = 6,
    multiline = true,
    hint,
    error,
    showCount = false,
    placeholder,
    maxlength,
    oninput,
  }: Props = $props();
  const { locale } = getToolEnv();
  const describedBy = $derived([hint ? `${id}-hint` : '', `${id}-error`].filter(Boolean).join(' '));
</script>

<div class="flex flex-col gap-1">
  <div class="flex items-baseline justify-between gap-2">
    <label for={id} class="text-sm font-medium">{label}</label>
    {#if showCount}
      <span class="text-base-content/60 text-xs tabular-nums">
        {m.ui_characters({ count: value.length.toLocaleString(locale) }, { locale })}
      </span>
    {/if}
  </div>
  {#if multiline}
    <textarea
      {id}
      class="textarea textarea-bordered w-full font-mono text-sm"
      class:textarea-error={error}
      {rows}
      {placeholder}
      {maxlength}
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      bind:value
      oninput={() => oninput?.(value)}></textarea>
  {:else}
    <input
      {id}
      type="text"
      class="input input-bordered w-full font-mono text-sm"
      class:input-error={error}
      {placeholder}
      {maxlength}
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      bind:value
      oninput={() => oninput?.(value)}
    />
  {/if}
  {#if hint}<p id="{id}-hint" class="text-base-content/70 text-xs">{hint}</p>{/if}
  <FieldError id="{id}-error" message={error} />
</div>
