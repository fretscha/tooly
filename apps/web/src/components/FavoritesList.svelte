<script lang="ts" module>
  export interface FavoriteTool {
    slug: string;
    name: string;
    description: string;
    href: string;
    serverOnly: boolean;
    server?: { label: string; hint: string } | undefined;
    labelAdd: string;
    labelRemove: string;
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { isToolVisible } from '../lib/catalog.ts';
  import { DEFAULT_CONFIG, loadPublicConfig, type PublicConfig } from '../lib/config.ts';
  import { favorites } from '../lib/favorites.svelte.ts';
  import FavoriteButton from './FavoriteButton.svelte';
  import ToolCard from './ToolCard.svelte';

  interface Props {
    title: string;
    tools: FavoriteTool[];
  }
  let { title, tools }: Props = $props();

  // Until config.json answers, server-only favorites stay hidden (same rule as the cards below).
  let config = $state.raw<PublicConfig>(DEFAULT_CONFIG);
  onMount(() => {
    void loadPublicConfig().then((loaded) => {
      config = loaded;
    });
  });

  const bySlug = $derived(new Map(tools.map((tool) => [tool.slug, tool])));
  const shown = $derived(
    favorites.slugs
      .map((slug) => bySlug.get(slug))
      .filter((tool): tool is FavoriteTool => tool !== undefined && isToolVisible(tool, config)),
  );
</script>

{#if shown.length > 0}
  <section aria-labelledby="favorites-title" class="mb-10">
    <h2 id="favorites-title" class="mb-4 text-xl font-semibold">{title}</h2>
    <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {#each shown as tool (tool.slug)}
        <li>
          <ToolCard name={tool.name} description={tool.description} href={tool.href} server={tool.server}>
            <FavoriteButton slug={tool.slug} labelAdd={tool.labelAdd} labelRemove={tool.labelRemove} />
          </ToolCard>
        </li>
      {/each}
    </ul>
  </section>
{/if}
