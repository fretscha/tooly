/**
 * Runs after `paraglide-js compile`. If the inlang plugin fails to load, the compiler can still write a module
 * with no messages, and the build would only fail later with an unrelated error (or not at all). This makes the
 * failure immediate and explicit.
 */
const modulePath = new URL('../src/paraglide/messages.js', import.meta.url);
try {
  const { m } = (await import(modulePath.href)) as { m: Record<string, unknown> };
  const siteName = m['site_name'];
  if (typeof siteName !== 'function' || (siteName as () => string)() !== 'tooly')
    throw new Error('the generated messages do not export site_name() === "tooly"');
  const count = Object.keys(m).length;
  console.log(`[check-paraglide] ${String(count)} messages compiled`);
} catch (error) {
  console.error(
    `[check-paraglide] Paraglide output in src/paraglide is missing or incomplete (did the message-format plugin load?): ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
