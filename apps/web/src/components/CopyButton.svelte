<script lang="ts">
  import { m } from '../paraglide/messages.js';
  import { logWarning } from '../lib/log.ts';
  import { getAnnouncer, getToolEnv } from '../lib/toolContext.ts';

  interface Props {
    /** Read on click, so a large output is not copied into a prop on every change. */
    text: () => string;
    label?: string | undefined;
    /** Accessible name when several buttons share the visible label, so each says what it copies. */
    accessibleName?: string | undefined;
    disabled?: boolean;
  }
  let { text, label, accessibleName, disabled = false }: Props = $props();
  const { locale } = getToolEnv();
  const announce = getAnnouncer();

  // Runs inside the click (a user gesture), which the asynchronous Clipboard API requires.
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text());
      announce(m.ui_copied({}, { locale }));
    } catch (error) {
      logWarning('CopyButton', 'clipboard write failed', error);
      announce(m.ui_copy_failed({}, { locale }));
    }
  }
</script>

<button type="button" class="btn btn-ghost btn-xs" {disabled} aria-label={accessibleName} onclick={copy}>
  {label ?? m.ui_copy({}, { locale })}
</button>
