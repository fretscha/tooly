import { registry } from '@tooly/tools';

/**
 * Tool slugs injected into client code as a compile-time constant (`__TOOLY_TOOL_SLUGS__`), shared by the Astro
 * and Vitest configs. Client code must not import the registry itself: its manifests pull in the tool
 * implementations, which the browser does not need for the shell.
 */
export const toolSlugsDefine = { __TOOLY_TOOL_SLUGS__: JSON.stringify(registry.tools.map((tool) => tool.slug)) };
