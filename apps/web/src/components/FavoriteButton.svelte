<script lang="ts">
  import { favorites } from '../lib/favorites.svelte.ts';
  import Icon from './Icon.svelte';

  interface Props {
    slug: string;
    labelAdd: string;
    labelRemove: string;
  }
  let { slug, labelAdd, labelRemove }: Props = $props();

  const pressed = $derived(favorites.has(slug));
</script>

<button
  type="button"
  class="btn btn-ghost btn-sm btn-square"
  class:text-warning={pressed}
  aria-pressed={pressed}
  aria-label={pressed ? labelRemove : labelAdd}
  title={pressed ? labelRemove : labelAdd}
  onclick={() => {
    favorites.toggle(slug);
  }}
>
  <Icon name="star" filled={pressed} />
</button>
