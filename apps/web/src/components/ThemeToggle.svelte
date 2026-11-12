<script lang="ts">
  import { onMount } from 'svelte';
  import { nextTheme, readThemeChoice, setThemeChoice, type ThemeChoice } from '../lib/theme.ts';
  import Icon, { type IconName } from './Icon.svelte';

  interface Props {
    labels: Record<ThemeChoice, string>;
  }
  let { labels }: Props = $props();

  const ICONS: Record<ThemeChoice, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' };

  // The server render cannot know the stored choice; theme.js already applied it, this only syncs the button.
  // Disabled until then, so a click before hydration is not lost.
  let choice = $state<ThemeChoice>('system');
  let mounted = $state(false);
  onMount(() => {
    choice = readThemeChoice();
    mounted = true;
  });

  function cycle(): void {
    choice = nextTheme(choice);
    setThemeChoice(choice);
  }
</script>

<button
  type="button"
  class="btn btn-ghost btn-sm btn-square"
  aria-label={labels[choice]}
  title={labels[choice]}
  data-theme-choice={choice}
  disabled={!mounted}
  onclick={cycle}
>
  <Icon name={ICONS[choice]} />
</button>
