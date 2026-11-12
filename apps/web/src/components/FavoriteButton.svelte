<script lang="ts">
  import { onMount } from 'svelte';
  import { favorites } from '../lib/favorites.svelte.ts';
  import Icon from './Icon.svelte';

  interface Props {
    slug: string;
    labelAdd: string;
    labelRemove: string;
  }
  let { slug, labelAdd, labelRemove }: Props = $props();

  // The server render cannot know the stored favorites: render disabled and unpressed until hydrated, so no click
  // is lost and no wrong pressed state is announced.
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  const pressed = $derived(mounted && favorites.has(slug));
</script>

<button
  type="button"
  class="btn btn-ghost btn-sm btn-square"
  class:text-warning={pressed}
  aria-pressed={pressed}
  disabled={!mounted}
  aria-label={pressed ? labelRemove : labelAdd}
  title={pressed ? labelRemove : labelAdd}
  onclick={() => {
    favorites.toggle(slug);
  }}
>
  <Icon name="star" filled={pressed} />
</button>
