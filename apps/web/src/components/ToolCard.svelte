<script lang="ts">
  import type { Snippet } from 'svelte';
  import ServerBadge from './ServerBadge.svelte';

  interface Props {
    name: string;
    description: string;
    href: string;
    server?: { label: string; hint: string } | undefined;
    /** The favorite button: an island passed in by the page, or a component when rendered inside an island. */
    children?: Snippet;
  }
  let { name, description, href, server, children }: Props = $props();
</script>

<article
  class="card card-border bg-base-100 relative h-full transition-colors hover:border-primary/50 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary"
>
  <div class="card-body gap-2 p-5">
    <div class="flex items-start justify-between gap-2">
      <h3 class="card-title text-base leading-snug">
        <!-- The stretched link makes the whole card clickable while the button stays a separate control. -->
        <a {href} class="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{name}</a>
      </h3>
      <div class="relative z-10 -mt-1 -mr-2">{@render children?.()}</div>
    </div>
    <p class="text-sm text-base-content/70">{description}</p>
    {#if server}
      <div class="card-actions mt-1"><ServerBadge label={server.label} hint={server.hint} /></div>
    {/if}
  </div>
</article>
